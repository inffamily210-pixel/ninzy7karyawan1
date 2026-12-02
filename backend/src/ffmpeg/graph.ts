export type Target = { I: number; TP: number; LRA: number };
export type Measured = { input_i: number; input_tp: number; input_lra: number; input_thresh: number; target_offset: number };
export const DEFAULT_TARGET: Target = { I: -14, TP: -1.5, LRA: 11 };

const num = (v: unknown) => { const s = String(v).trim().toLowerCase(); return s === '-inf' ? -Infinity : s === 'inf' ? Infinity : Number(s); };

/** Reads the JSON block that loudnorm prints to stderr (the last one wins). */
export function parseLoudnorm(stderr: string): Measured {
  const blocks = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/g);
  if (!blocks) throw new Error('loudnorm did not report measurements');
  const j = JSON.parse(blocks[blocks.length - 1]);
  return { input_i: num(j.input_i), input_tp: num(j.input_tp), input_lra: num(j.input_lra), input_thresh: num(j.input_thresh), target_offset: num(j.target_offset) };
}

/** Pass 1 (no measurement): analyse. Pass 2 (with measurement): linear, artefact-free normalisation. */
export function loudnormFilter(t: Target, m?: Measured): string {
  const base = `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}`;
  if (!m) return `${base}:print_format=json`;
  return `${base}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true:print_format=summary`;
}

/**
 * Input 0 = the Remotion master (voiceover). Input 1 (optional) = looped background music.
 * Music is trimmed to the video, faded in/out, and ducked under the voice with a sidechain compressor.
 */
export function buildAudioGraph(o: { music: boolean; musicVolume?: number; target: Target; measured?: Measured; durationSec: number }): string {
  const ln = `${loudnormFilter(o.target, o.measured)},aresample=48000`;
  if (!o.music) return `[0:a]${ln}[aout]`;
  const d = o.durationSec.toFixed(2), fadeAt = Math.max(0, o.durationSec - 2).toFixed(2);
  return [
    '[0:a]asplit=2[vo][sc]',
    `[1:a]atrim=0:${d},asetpts=PTS-STARTPTS,volume=${o.musicVolume ?? 0.25},afade=t=in:d=1,afade=t=out:st=${fadeAt}:d=2[m]`,
    '[m][sc]sidechaincompress=threshold=0.03:ratio=10:attack=20:release=400[duck]',
    '[vo][duck]amix=inputs=2:duration=first:normalize=0[mix]',
    `[mix]${ln}[aout]`,
  ].join(';');
}
