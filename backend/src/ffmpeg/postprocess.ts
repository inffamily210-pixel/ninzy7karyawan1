import { buildAudioGraph, DEFAULT_TARGET, parseLoudnorm } from './graph';
import type { Measured } from './graph';
import { evaluateFinal, needsVideoReencode, parseProbe } from './parse';
import type { ProbeInfo } from './parse';
import { run } from './run';

export async function probeFile(ffprobe: string, file: string): Promise<ProbeInfo> {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], 60_000);
  return parseProbe(JSON.parse(stdout));
}

type Bins = { ffmpeg: string; ffprobe: string };
type Mix = { music: string | null; musicVolume: number; durationSec: number; targetLufs: number };

async function measure(b: Bins, input: string, m: Mix): Promise<Measured> {
  const target = { ...DEFAULT_TARGET, I: m.targetLufs };
  const graph = buildAudioGraph({ music: Boolean(m.music), musicVolume: m.musicVolume, target, durationSec: m.durationSec });
  const args = ['-hide_banner', '-nostats', '-i', input, ...(m.music ? ['-stream_loop', '-1', '-i', m.music] : []),
    '-filter_complex', graph, '-map', '[aout]', '-t', m.durationSec.toFixed(2), '-f', 'null', '-'];
  return parseLoudnorm((await run(b.ffmpeg, args)).stderr);
}

/**
 * Takes the Remotion master and produces the delivery file:
 * two-pass loudness normalisation, optional ducked background music, video copied without re-encoding when it already conforms,
 * faststart MP4. Then verifies the result by probing and re-measuring it.
 */
export async function postProcess(o: {
  bins: Bins; input: string; output: string; music: string | null; musicVolume: number; targetLufs: number;
  expected: { width: number; height: number; fps: number; durationMs: number };
}) {
  const { bins, input, output } = o;
  const master = await probeFile(bins.ffprobe, input);
  if (!master.hasAudio) throw new Error('The rendered master has no audio track');
  const mix: Mix = { music: o.music, musicVolume: o.musicVolume, durationSec: master.durationMs / 1000, targetLufs: o.targetLufs };
  const target = { ...DEFAULT_TARGET, I: o.targetLufs };

  const before = await measure(bins, input, mix); // pass 1
  if (!isFinite(before.input_i)) throw new Error('The rendered audio is silent; refusing to produce a final video');
  const graph = buildAudioGraph({ music: Boolean(o.music), musicVolume: o.musicVolume, target, measured: before, durationSec: mix.durationSec });

  const reencode = needsVideoReencode(master, o.expected.fps);
  const args = ['-y', '-hide_banner', '-nostats', '-i', input, ...(o.music ? ['-stream_loop', '-1', '-i', o.music] : []),
    '-filter_complex', graph, '-map', '0:v:0', '-map', '[aout]',
    ...(reencode ? ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(o.expected.fps)] : ['-c:v', 'copy']),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', mix.durationSec.toFixed(2), '-movflags', '+faststart', output];
  await run(bins.ffmpeg, args); // pass 2

  const probe = await probeFile(bins.ffprobe, output);
  const after = await measure(bins, output, { ...mix, music: null }); // what a viewer will actually hear
  const { errors, warnings } = evaluateFinal(probe, o.expected, after, o.targetLufs);
  return { probe, before, after, videoMode: reencode ? 'reencode' : 'copy', errors, warnings };
}
