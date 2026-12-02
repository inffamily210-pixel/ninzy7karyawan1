import { describe, expect, it } from 'vitest';
import { cameraTransform } from '../../remotion/src/camera';
import { sniffMime } from '../src/media/sniff';
import { buildSubtitleCues, buildTimeline, SceneInput, videoSize } from '../src/render/timeline';
import { reconcileDurations } from '../src/voice/timing';

const scene = (o: Partial<SceneInput> = {}): SceneInput => ({
  id: 's', index: 1, sceneMs: 4000, audioMs: 3500, subtitleText: 'Stop scrolling right now because this matters a lot', cameraMove: 'push_in',
  transition: 'fade', imageUrl: 'http://x/i.png', clip: null, audioUrl: 'http://x/a.mp3', ...o,
});

describe('reconcileDurations', () => {
  it('uses real audio length plus a pause, longer tail on the last scene, and a minimum', () => {
    const r = reconcileDurations([3000, 800, 5000]);
    expect(r.sceneMs).toEqual([3400, 1500, 5700]);
    expect(r.totalMs).toBe(10600);
  });
});

describe('videoSize', () => {
  it('gives exact dimensions per aspect and resolution', () => {
    expect(videoSize('9:16', '1080p')).toEqual({ width: 1080, height: 1920 });
    expect(videoSize('16:9', '720p')).toEqual({ width: 1280, height: 720 });
    expect(videoSize('1:1', '4k')).toEqual({ width: 2160, height: 2160 });
    expect(videoSize('9:16', '4k')).toEqual({ width: 2160, height: 3840 });
  });
});

describe('subtitle cues', () => {
  const text = 'Stop scrolling right now because this matters a lot to everyone watching';
  it('cover the whole audio contiguously, in short phrases', () => {
    const cues = buildSubtitleCues(text, 6000);
    expect(cues[0].startMs).toBe(0);
    expect(cues[cues.length - 1].endMs).toBe(6000);
    cues.forEach((c, i) => { expect(c.text.split(' ').length).toBeLessThanOrEqual(4); if (i) expect(c.startMs).toBe(cues[i - 1].endMs); });
    expect(cues.map(c => c.text).join(' ')).toBe(text);
  });
  it('handles empty text and keeps an over-long word on its own', () => {
    expect(buildSubtitleCues('   ', 1000)).toEqual([]);
    expect(buildSubtitleCues('a Pneumonoultramicroscopicsilicovolcanoconiosis b', 1000).length).toBeGreaterThanOrEqual(2);
  });
});

describe('buildTimeline', () => {
  const t = buildTimeline({ fps: 30, width: 1080, height: 1920, scenes: [scene({ id: 'a' }), scene({ id: 'b', transition: 'slide' }), scene({ id: 'c', sceneMs: 5000, audioMs: 4300 })] });
  it('sums to the reconciled durations with no frame drift', () => {
    expect(t.durationInFrames).toBe(Math.round((4000 + 4000 + 5000) * 30 / 1000));
    expect(t.scenes.map(s => s.startFrame)).toEqual([0, 120, 240]);
    expect(t.scenes.reduce((a, s) => a + s.durationFrames, 0)).toBe(t.durationInFrames);
  });
  it('never lets audio outrun its scene, and transitions fit inside the previous scene tail', () => {
    t.scenes.forEach(s => expect(s.audio!.durationFrames).toBeLessThanOrEqual(s.durationFrames));
    expect(t.scenes[0].transitionIn).toEqual({ type: 'cut', frames: 0 });
    expect(t.scenes[1].transitionIn.type).toBe('fade');
    expect(t.scenes[1].transitionIn.frames).toBeLessThanOrEqual(Math.round(30 * 0.5)); // gap of 500ms
    expect(t.scenes[2].transitionIn.type).toBe('slide');
  });
  it('turns a transition into a cut when the previous scene has no room for it', () => {
    const tt = buildTimeline({ fps: 30, width: 720, height: 1280, scenes: [scene({ sceneMs: 3000, audioMs: 3000 }), scene()] });
    expect(tt.scenes[1].transitionIn).toEqual({ type: 'cut', frames: 0 });
  });
  it('clamps clip speed and clip length to the scene', () => {
    const tt = buildTimeline({ fps: 30, width: 720, height: 1280, scenes: [scene({ sceneMs: 10000, audioMs: 9000, clip: { url: 'u', ms: 2000 } })] });
    expect(tt.scenes[0].clip!.playbackRate).toBe(0.5);
    expect(tt.scenes[0].clip!.durationFrames).toBeLessThanOrEqual(tt.scenes[0].durationFrames);
  });
});

describe('camera + audio sniffing', () => {
  it('keeps pans zoomed in so edges never show', () => {
    expect(cameraTransform('pan_left', 0.5)).toContain('scale(1.12)');
    expect(cameraTransform('push_in', 0)).toBe('scale(1)');
    expect(cameraTransform('push_in', 1)).toBe('scale(1.15)');
  });
  it('recognises mp3 and wav audio', () => {
    expect(sniffMime(Buffer.from('ID3' + 'x'.repeat(20)))).toBe('audio/mpeg');
    expect(sniffMime(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]))).toBe('audio/wav');
  });
});
