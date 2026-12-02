import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { config } from '../config';
import { query, tx } from '../db';
import { probeDurationMs } from '../media/probe';
import { HandlerContext, NonRetryableError, registerHandler } from '../orchestrator/handlers';
import { getObjectBytes, presignGetInternal, putObject } from '../storage';
import { renderTimeline } from './remotion';
import { buildTimeline, SceneInput, videoSize } from './timeline';

const ORDER = ['720p', '1080p', '4k'];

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
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-render-'));
  try {
    const outFile = path.join(dir, 'out.mp4'), thumbFile = path.join(dir, 'thumb.jpg');
    let lastLogged = -1;
    await renderTimeline(timeline, {
      outFile, thumbFile, thumbFrame: Math.min(Math.round(p.fps * 0.8), timeline.durationInFrames - 1),
      onProgress: pr => { const pct = Math.floor(pr * 10) * 10; if (pct > lastLogged) { lastLogged = pct; void ctx.log('info', `Render ${pct}%`); } },
    });
    const bytes = await fs.readFile(outFile);
    const actualMs = await probeDurationMs(bytes, 'video/mp4'); // verify the file is playable and the right length
    const expectedMs = Math.round((timeline.durationInFrames * 1000) / timeline.fps);
    if (Math.abs(actualMs - expectedMs) > 600) throw new Error(`Rendered video is ${actualMs}ms but the timeline is ${expectedMs}ms`);

    const thumb = await fs.readFile(thumbFile);
    const { renderId, version, key, thumbKey } = await tx(async c => {
      await c.query('SELECT 1 FROM projects WHERE id=$1 FOR UPDATE', [p.id]);
      const { rows: [v] } = await c.query('SELECT COALESCE(max(version),0)+1 AS v FROM video_renders WHERE project_id=$1', [p.id]);
      const { rows: [r] } = await c.query(
        `INSERT INTO video_renders(project_id,version,status,width,height,fps,duration_ms) VALUES($1,$2,'COMPLETED',$3,$4,$5,$6) RETURNING id`,
        [p.id, v.v, size.width, size.height, p.fps, actualMs]);
      const key = `projects/${p.id}/renders/${r.id}.mp4`, thumbKey = `projects/${p.id}/renders/${r.id}.jpg`;
      await putObject(key, bytes, 'video/mp4'); await putObject(thumbKey, thumb, 'image/jpeg');
      await c.query('UPDATE video_renders SET storage_key=$2,thumbnail_key=$3 WHERE id=$1', [r.id, key, thumbKey]);
      return { renderId: r.id as string, version: v.v as number, key, thumbKey };
    });
    await ctx.log('info', `Render v${version}: ${size.width}x${size.height} @${p.fps}fps, ${(actualMs / 1000).toFixed(1)}s, ${(bytes.length / 1e6).toFixed(1)}MB`);
    // Phase 7 adds FFmpeg post-processing (loudness normalisation, final encode); this is the Remotion master.
    return { render_id: renderId, version, storage_key: key, thumbnail_key: thumbKey, width: size.width, height: size.height, fps: p.fps, duration_ms: actualMs, engine: 'remotion', post_processed: false };
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}, { timeoutMs: 45 * 60_000 });
