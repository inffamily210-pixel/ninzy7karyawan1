import { createHash } from 'crypto';
import { query } from '../db';
import { probeDurationMs } from '../media/probe';
import { HandlerContext, NonRetryableError, registerHandler } from '../orchestrator/handlers';
import { mapLimit } from '../util/pool';
import { getTtsProvider } from '../voice';
import { reconcileDurations } from '../voice/timing';
import { assertAudioBudget, saveAudio } from './store';

registerHandler('voice', async (ctx: HandlerContext) => {
  const sbId = (ctx.inputs.storyboard as any)?.storyboard_id;
  if (!sbId) throw new Error('Storyboard output is missing; cannot generate voice');
  const scenes = await query('SELECT id,idx,narration_text FROM scenes WHERE storyboard_id=$1 ORDER BY idx', [sbId]);
  const lang = ctx.project.language === 'id' ? 'id' : 'en';
  const tts = getTtsProvider();
  const speed = Number(ctx.project.voice_speed ?? 1);
  const voice: string | undefined = ctx.project.narrator_voice || undefined;
  const tone: string = ctx.project.voice_tone || 'natural, engaging, clear';
  const pid = ctx.project.id as string;

  const parts = await mapLimit(scenes, 3, async s => {
    const text = String(s.narration_text ?? '').trim();
    if (!text) throw new NonRetryableError(`Scene ${s.idx} has no narration text`);
    const hash = createHash('sha256').update(JSON.stringify([text, voice, speed, tone, tts.name, tts.model, lang])).digest('hex').slice(0, 32);
    const [ex] = await query<{ id: string; duration_ms: number }>(`SELECT id,duration_ms FROM audio_assets WHERE scene_id=$1 AND kind='voiceover' AND content_hash=$2 LIMIT 1`, [s.id, hash]);
    if (ex) return { scene_id: s.id as string, index: s.idx as number, audio_asset_id: ex.id, audio_ms: ex.duration_ms }; // resume: no second charge
    await assertAudioBudget(pid);
    const out = await tts.synthesize({ text, language: lang, voice, speed, instructions: `Speak in ${lang === 'id' ? 'Indonesian' : 'English'}. Tone: ${tone}.` });
    const audioMs = await probeDurationMs(out.bytes, out.mime); // the truth comes from the file
    if (audioMs < 300) throw new Error(`Scene ${s.idx}: generated audio is only ${audioMs}ms`);
    const saved = await saveAudio({ projectId: pid, sceneId: s.id, provider: tts.name, model: tts.model, bytes: out.bytes, durationMs: audioMs, hash, meta: { voice: out.voice, ...out.meta, tone } });
    await ctx.log('info', `Scene ${s.idx}: voiceover ${(audioMs / 1000).toFixed(1)}s`);
    return { scene_id: s.id as string, index: s.idx as number, audio_asset_id: saved.id, audio_ms: audioMs };
  });

  const { sceneMs, totalMs } = reconcileDurations(parts.map(p => p.audio_ms));
  for (const [i, p] of parts.entries()) await query('UPDATE scenes SET actual_duration_ms=$2 WHERE id=$1', [p.scene_id, sceneMs[i]]);

  const targetMs = ctx.project.duration_sec * 1000;
  const deviation = (totalMs - targetMs) / targetMs;
  const warning = Math.abs(deviation) > 0.25 ? `Real narration runs ${(totalMs / 1000).toFixed(1)}s but ${ctx.project.duration_sec}s was requested (${Math.round(deviation * 100)}%).` : null;
  if (warning) await ctx.log('warn', warning);
  return {
    provider: `${tts.name}/${tts.model}`, voice: voice ?? 'default', language: lang, speed, total_ms: totalMs, target_ms: targetMs, duration_warning: warning,
    scenes: parts.map((p, i) => ({ ...p, scene_ms: sceneMs[i] })),
  };
});
