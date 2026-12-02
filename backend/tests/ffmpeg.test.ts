import { describe, expect, it } from 'vitest';
import { buildAudioGraph, DEFAULT_TARGET, loudnormFilter, parseLoudnorm } from '../src/ffmpeg/graph';
import { checkPlatformSpec, cuesToSrt, evaluateFinal, needsVideoReencode, parseProbe, srtTime } from '../src/ffmpeg/parse';

const stderr = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-23.54",\n\t"input_tp" : "-4.10",\n\t"input_lra" : "3.20",\n\t"input_thresh" : "-34.10",\n\t"output_i" : "-14.1",\n\t"target_offset" : "0.03"\n}\n`;
const probeJson = (o: any = {}) => ({
  streams: [{ codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: 1080, height: 1920, avg_frame_rate: '30/1', ...o.v },
    ...(o.noAudio ? [] : [{ codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', ...o.a }])],
  format: { duration: '12.000', size: '5000000', ...o.f },
});

describe('loudness + audio graph', () => {
  it('parses the JSON block loudnorm prints, including silence', () => {
    expect(parseLoudnorm(stderr)).toEqual({ input_i: -23.54, input_tp: -4.1, input_lra: 3.2, input_thresh: -34.1, target_offset: 0.03 });
    expect(parseLoudnorm(stderr.replace('-23.54', '-inf')).input_i).toBe(-Infinity);
    expect(() => parseLoudnorm('nothing here')).toThrow();
  });
  it('uses measurement only on the linear second pass', () => {
    expect(loudnormFilter(DEFAULT_TARGET)).toContain('print_format=json');
    const m = parseLoudnorm(stderr);
    expect(loudnormFilter(DEFAULT_TARGET, m)).toMatch(/measured_I=-23.54.*linear=true/);
  });
  it('builds a voice-only graph and a ducked music graph', () => {
    expect(buildAudioGraph({ music: false, target: DEFAULT_TARGET, durationSec: 10 })).toMatch(/^\[0:a\]loudnorm=.*aresample=48000\[aout\]$/);
    const g = buildAudioGraph({ music: true, musicVolume: 0.2, target: DEFAULT_TARGET, durationSec: 10 });
    expect(g).toContain('sidechaincompress'); expect(g).toContain('volume=0.2'); expect(g).toContain('afade=t=out:st=8.00'); expect(g).toContain('[aout]');
  });
});

describe('probe + validation', () => {
  const exp = { width: 1080, height: 1920, fps: 30, durationMs: 12000 };
  const quiet = { input_i: -14.2, input_tp: -2 };
  it('parses ffprobe output', () => {
    expect(parseProbe(probeJson())).toMatchObject({ width: 1080, fps: 30, vcodec: 'h264', hasAudio: true, durationMs: 12000, sampleRate: 48000 });
    expect(() => parseProbe({ streams: [] })).toThrow();
  });
  it('copies the video only when it already conforms', () => {
    expect(needsVideoReencode(parseProbe(probeJson()), 30)).toBe(false);
    expect(needsVideoReencode(parseProbe(probeJson({ v: { pix_fmt: 'yuv444p' } })), 30)).toBe(true);
    expect(needsVideoReencode(parseProbe(probeJson()), 60)).toBe(true);
  });
  it('fails on missing audio, wrong size/duration, clipping and silence; warns on loudness', () => {
    expect(evaluateFinal(parseProbe(probeJson()), exp, quiet, -14)).toEqual({ errors: [], warnings: [] });
    expect(evaluateFinal(parseProbe(probeJson({ noAudio: true })), exp, quiet, -14).errors[0]).toMatch(/no audio/);
    expect(evaluateFinal(parseProbe(probeJson({ v: { width: 720 } })), exp, quiet, -14).errors[0]).toMatch(/size/);
    expect(evaluateFinal(parseProbe(probeJson({ f: { duration: '14.5' } })), exp, quiet, -14).errors[0]).toMatch(/duration/);
    expect(evaluateFinal(parseProbe(probeJson()), exp, { input_i: -14, input_tp: -0.1 }, -14).errors[0]).toMatch(/clipping/);
    expect(evaluateFinal(parseProbe(probeJson()), exp, { input_i: -Infinity, input_tp: -Infinity }, -14).errors[0]).toMatch(/silent/);
    expect(evaluateFinal(parseProbe(probeJson()), exp, { input_i: -20, input_tp: -3 }, -14).warnings[0]).toMatch(/loudness/);
  });
  it('checks platform limits', () => {
    expect(checkPlatformSpec('tiktok', parseProbe(probeJson()))).toEqual([]);
    expect(checkPlatformSpec('tiktok', parseProbe(probeJson({ f: { duration: '1.0' } })))[0]).toMatch(/duration/);
    expect(checkPlatformSpec('youtube', parseProbe(probeJson()))).toEqual([]);
  });
});

describe('srt', () => {
  it('formats timestamps and offsets cues by scene start', () => {
    expect(srtTime(3723004)).toBe('01:02:03,004');
    const srt = cuesToSrt({ fps: 30, scenes: [{ startFrame: 0, cues: [{ text: 'Hello', startFrame: 0, endFrame: 30 }] }, { startFrame: 90, cues: [{ text: 'World', startFrame: 15, endFrame: 45 }] }] });
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:01,000\nHello');
    expect(srt).toContain('2\n00:00:03,500 --> 00:00:04,500\nWorld');
  });
});
