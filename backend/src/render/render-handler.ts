import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { config } from '../config';
import { query, tx } from '../db';
import { checkPlatformSpec, cuesToSrt } from '../ffmpeg/parse';
import { postProcess } from '../ffmpeg/postprocess';
import { probeDurationMs } from '../media/probe';
import { extFor, sniffMime } from '../media/sniff';
import { HandlerContext, NonRetryableError, registerHandler } from '../orchestrator/handlers';
import { getObjectBytes, presignGetInternal, putObject } from '../storage';
import { renderTimeline } from './remotion';
import { buildTimeline, SceneInput, videoSize } from './timeline';

const ORDER = ['720p', '1080p', '4k'];
const round1 = (n: number) => (isFinite(n) ? Math.round(n * 10) / 10 : null);
const loud = (m: { input_i: number; input_tp: number; input_lra: number }) => ({ lufs: round1(m.input_i), true_peak_dbtp: round1(m.input_tp), lra: round1(m.input_lra) });

registerHandler('render', async (ctx: HandlerContext) => {
  const p = ctx.project;
  if (ORDER.indexOf(p.resolution) > ORDER.indexOf(config.MAX_RENDER_RESOLUTION))
    throw new NonRetryableError(`Resolution ${p.resolution} exceeds this server's limit (MAX_RENDER_RESOLUTION=${config.MAX_RENDER_RESOLUTION})`);
  const sbId = (ctx.inputs.assets as any)?.storyboard_id;
  if (!sbId) throw new Error('Assets output is missing; cannot render');
  const scenes = await query('SELECT * FROM scenes WHERE storyboard_id=$1 ORDER BY idx', [sbId]);
  const ids = scenes.map((s: any) => s.id);
  const visuals = await query(`SELECT DISTINCT ON (scene_id,kind) scene_id,kind,storage_key FROM visual_assets WHERE scene_id=ANY($1) AND approved AND kind IN ('scene_image','scene_clip') ORDER BY scene_id,kind,created_at DESC`, [ids]);
  const audios = await query(`SELECT DISTINCT ON (scene_id) scene_id,storage_key,duration_ms FROM audio_assets WHERE scene_id=ANY($1) AND kind='voiceover' ORDER BY scene_id,created_at DESC`, [ids]);
  const [music] = await query(`SELECT id,storage_key,license FROM audio_assets WHERE project_id=$1 AND kind='music' ORDER BY created_at DESC LIMIT 1`, [p.id]);

  // Never render around a hole: every scene needs a visual, a voiceover and a reconciled duration.
  const missing: string[] = [];
  const inputs: SceneInput[] = [];
  for (const s of scenes) {
    const img = visuals.find((v: any) => v.scene_id === s.id && v.kind === 'scene_image');
    const clip = visuals.find((v: any) => v.scene_id === s.id && v.kind === 'scene_clip');
    const aud = audios.find((a: any) => a.scene_id === s.id);
    if (!img && !clip) missing.push(`scene ${s.idx}: visual`);
    if (!aud) missing.push(`scene ${s.idx}: voiceover`);
    if (!s.actual_duration_ms) missing.push(`scene ${s.idx}: reconciled duration`);
    if (missing.length) continue;
    let clipInfo: SceneInput['clip'] = null;
    if (clip) clipInfo = { url: await presignGetInternal(clip.storage_key), ms: await probeDurationMs(await getObjectBytes(clip.storage_key)) };
    inputs.push({
      id: s.id, index: s.idx, sceneMs: s.actual_duration_ms, audioMs: aud.duration_ms, subtitleText: s.subtitle_text ?? '',
      cameraMove: s.camera_move ?? 'static', transition: s.transition ?? 'cut',
      imageUrl: img ? await presignGetInternal(img.storage_key) : null, clip: clipInfo, audioUrl: await presignGetInternal(aud.storage_key),
    });
  }
  if (missing.length) throw new Error(`Cannot render, missing: ${missing.join('; ')}`);

  const size = videoSize(p.aspect_ratio, p.resolution);
  const timeline = buildTimeline({ scenes: inputs, fps: p.fps, ...size });
  const expectedMs = Math.round((timeline.durationInFrames * 1000) / timeline.fps);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-render-'));
  try {
    const master = path.join(dir, 'master.mp4'), final = path.join(dir, 'final.mp4'), thumbFile = path.join(dir, 'thumb.jpg');
    let lastLogged = -1;
    await renderTimeline(timeline, {
      outFile: master, thumbFile, thumbFrame: Math.min(Math.round(p.fps * 0.8), timeline.durationInFrames - 1),
      onProgress: pr => { const pct = Math.floor(pr * 10) * 10; if (pct > lastLogged) { lastLogged = pct; void ctx.log('info', `Remotion render ${pct}%`); } },
    });

    let musicFile: string | null = null;
    if (music) {
      const mb = await getObjectBytes(music.storage_key);
      musicFile = path.join(dir, `music.${extFor(sniffMime(mb) ?? 'audio/mpeg')}`);
      await fs.writeFile(musicFile, mb);
      await ctx.log('info', `Mixing background music (${music.license})`);
    }
    let post;
    try {
      post = await postProcess({
        bins: { ffmpeg: config.FFMPEG_PATH, ffprobe: config.FFPROBE_PATH }, input: master, output: final, music: musicFile,
        musicVolume: config.MUSIC_VOLUME, targetLufs: config.LOUDNESS_TARGET_LUFS, expected: { width: size.width, height: size.height, fps: p.fps, durationMs: expectedMs },
      });
    } catch (e: any) { throw e?.notFound ? new NonRetryableError('FFmpeg/ffprobe not found: install FFmpeg (>= 4.4) or set FFMPEG_PATH / FFPROBE_PATH') : e; }
    if (post.errors.length) throw new Error(`Final video failed validation: ${post.errors.join('; ')}`);
    const platformIssues = checkPlatformSpec(p.platform, post.probe);
    for (const w of [...post.warnings, ...platformIssues]) await ctx.log('warn', w);

    // Upload first, then record, so a database row never points at a missing file.
    const renderId = randomUUID();
    const base = `projects/${p.id}/renders/${renderId}`;
    const [finalBytes, masterBytes, thumb] = await Promise.all([fs.readFile(final), fs.readFile(master), fs.readFile(thumbFile)]);
    const srtKey = `${base}.srt`;
    await Promise.all([
      putObject(`${base}.mp4`, finalBytes, 'video/mp4'), putObject(`${base}-master.mp4`, masterBytes, 'video/mp4'),
      putObject(`${base}.jpg`, thumb, 'image/jpeg'), putObject(srtKey, Buffer.from(cuesToSrt(timeline), 'utf8'), 'application/x-subrip'),
    ]);
    const meta = {
      engine: 'remotion+ffmpeg', master_key: `${base}-master.mp4`, srt_key: srtKey, video_mode: post.videoMode, warnings: post.warnings, platform_issues: platformIssues,
      probe: post.probe, audio: { before: loud(post.before), after: loud(post.after), target_lufs: config.LOUDNESS_TARGET_LUFS },
      music: music ? { asset_id: music.id, license: music.license } : null, subtitles: { burned_in: true, timing: 'proportional to real audio length' },
    };
    const version = await tx(async c => {
      await c.query('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [p.id]);
      const { rows: [v] } = await c.query('SELECT COALESCE(max(version),0)+1 AS v FROM video_renders WHERE project_id=$1', [p.id]);
      await c.query(
        `INSERT INTO video_renders(id,project_id,version,status,storage_key,thumbnail_key,width,height,fps,duration_ms,meta) VALUES($1,$2,$3,'COMPLETED',$4,$5,$6,$7,$8,$9,$10)`,
        [renderId, p.id, v.v, `${base}.mp4`, `${base}.jpg`, size.width, size.height, p.fps, post.probe.durationMs, JSON.stringify(meta)]);
      return v.v as number;
    });
    await ctx.log('info', `Render v${version}: ${size.width}x${size.height} @${p.fps}fps, ${(post.probe.durationMs / 1000).toFixed(1)}s, ${(finalBytes.length / 1e6).toFixed(1)}MB, ${post.videoMode === 'copy' ? 'video copied' : 're-encoded'}, ${meta.audio.after.lufs} LUFS`);
    return { render_id: renderId, version, storage_key: `${base}.mp4`, thumbnail_key: `${base}.jpg`, width: size.width, height: size.height, fps: p.fps, duration_ms: post.probe.durationMs, ...meta };
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}, { timeoutMs: 45 * 60_000 });
