export type ProbeInfo = {
  durationMs: number; width: number; height: number; fps: number; vcodec: string; pixFmt: string;
  acodec: string | null; sampleRate: number | null; hasAudio: boolean; sizeBytes: number;
};

export function parseProbe(j: any): ProbeInfo {
  const v = j.streams?.find((s: any) => s.codec_type === 'video');
  const a = j.streams?.find((s: any) => s.codec_type === 'audio');
  if (!v) throw new Error('File has no video stream');
  const rate = v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate;
  const [n, d] = String(rate).split('/').map(Number);
  return {
    durationMs: Math.round(Number(j.format?.duration ?? v.duration) * 1000), width: v.width, height: v.height, fps: d ? n / d : n,
    vcodec: v.codec_name, pixFmt: v.pix_fmt, acodec: a?.codec_name ?? null, sampleRate: a ? Number(a.sample_rate) : null,
    hasAudio: Boolean(a), sizeBytes: Number(j.format?.size ?? 0),
  };
}

/** Video is copied untouched (no generation loss) unless it is not already plain H.264 / yuv420p at the right frame rate. */
export const needsVideoReencode = (p: ProbeInfo, fps: number) => p.vcodec !== 'h264' || p.pixFmt !== 'yuv420p' || Math.abs(p.fps - fps) > 0.1;

type Loud = { input_i: number; input_tp: number };

/** Hard errors fail the render; warnings are reported to QC and the user. */
export function evaluateFinal(
  p: ProbeInfo, exp: { width: number; height: number; fps: number; durationMs: number }, after: Loud | null, targetLufs: number,
) {
  const errors: string[] = [], warnings: string[] = [];
  if (!p.hasAudio) errors.push('final video has no audio track');
  if (p.vcodec !== 'h264') errors.push(`video codec is ${p.vcodec}, expected h264`);
  if (p.width !== exp.width || p.height !== exp.height) errors.push(`size is ${p.width}x${p.height}, expected ${exp.width}x${exp.height}`);
  if (Math.abs(p.durationMs - exp.durationMs) > 600) errors.push(`duration is ${p.durationMs}ms, expected about ${exp.durationMs}ms`);
  if (after) {
    if (!isFinite(after.input_i)) errors.push('final audio is silent');
    else {
      if (after.input_tp > -0.5) errors.push(`audio true peak ${after.input_tp.toFixed(1)} dBTP risks clipping`);
      if (Math.abs(after.input_i - targetLufs) > 2) warnings.push(`loudness ${after.input_i.toFixed(1)} LUFS is off the ${targetLufs} LUFS target`);
    }
  }
  if (Math.abs(p.fps - exp.fps) > 0.5) warnings.push(`frame rate is ${p.fps.toFixed(2)}, expected ${exp.fps}`);
  if (p.sampleRate && p.sampleRate !== 48000) warnings.push(`audio sample rate is ${p.sampleRate}`);
  return { errors, warnings };
}

// Starting-point limits. Verify them against the platform's current documentation before relying on them (Phase 9 re-checks TikTok).
const LIMITS: Record<string, { minSec: number; maxSec: number; minFps: number; maxFps: number; minSide: number; maxSide: number; maxBytes: number }> = {
  tiktok: { minSec: 3, maxSec: 600, minFps: 23, maxFps: 60, minSide: 360, maxSide: 4096, maxBytes: 4 * 1024 ** 3 },
};
export function checkPlatformSpec(platform: string, p: ProbeInfo): string[] {
  const l = LIMITS[platform];
  if (!l) return [];
  const out: string[] = [], sec = p.durationMs / 1000;
  if (sec < l.minSec || sec > l.maxSec) out.push(`duration ${sec.toFixed(1)}s is outside ${l.minSec}-${l.maxSec}s`);
  if (p.fps < l.minFps || p.fps > l.maxFps) out.push(`frame rate ${p.fps.toFixed(1)} is outside ${l.minFps}-${l.maxFps}`);
  if (Math.min(p.width, p.height) < l.minSide || Math.max(p.width, p.height) > l.maxSide) out.push(`resolution ${p.width}x${p.height} is outside ${l.minSide}-${l.maxSide}px`);
  if (p.sizeBytes > l.maxBytes) out.push('file is too large');
  return out;
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
export function srtTime(msIn: number) {
  const ms = Math.max(0, Math.round(msIn));
  return `${pad(Math.floor(ms / 3600000), 2)}:${pad(Math.floor((ms % 3600000) / 60000), 2)}:${pad(Math.floor((ms % 60000) / 1000), 2)},${pad(ms % 1000, 3)}`;
}
/** Sidecar subtitles (SRT) from the timeline cues; the burned-in subtitles come from the same cues. */
export function cuesToSrt(t: { fps: number; scenes: { startFrame: number; cues: { text: string; startFrame: number; endFrame: number }[] }[] }): string {
  let i = 0;
  const out: string[] = [];
  for (const s of t.scenes) for (const c of s.cues)
    out.push(`${++i}\n${srtTime(((s.startFrame + c.startFrame) * 1000) / t.fps)} --> ${srtTime(((s.startFrame + c.endFrame) * 1000) / t.fps)}\n${c.text}\n`);
  return out.join('\n');
}
