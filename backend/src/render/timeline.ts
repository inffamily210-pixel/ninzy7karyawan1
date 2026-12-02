// NOTE: keep these types in sync with remotion/src/types.ts
export type CameraMove = 'static' | 'push_in' | 'pull_out' | 'pan_left' | 'pan_right' | 'tilt_up' | 'tilt_down';
export type TransitionType = 'cut' | 'fade' | 'slide' | 'zoom';
export type Cue = { text: string; startFrame: number; endFrame: number };
export type TimelineScene = {
  id: string; index: number; startFrame: number; durationFrames: number; cameraMove: CameraMove;
  transitionIn: { type: TransitionType; frames: number };
  image: string | null; clip: { src: string; playbackRate: number; durationFrames: number } | null;
  audio: { src: string; durationFrames: number } | null; cues: Cue[];
};
export type Timeline = {
  fps: number; width: number; height: number; durationInFrames: number; title: string | null;
  style: { accent: string; progressBar: boolean }; scenes: TimelineScene[];
};
export type SceneInput = {
  id: string; index: number; sceneMs: number; audioMs: number; subtitleText: string; cameraMove: CameraMove; transition: TransitionType;
  imageUrl: string | null; clip: { url: string; ms: number } | null; audioUrl: string | null;
};

export function videoSize(aspect: '9:16' | '16:9' | '1:1', res: '720p' | '1080p' | '4k') {
  const short = { '720p': 720, '1080p': 1080, '4k': 2160 }[res];
  const long = Math.round((short * 16) / 9 / 2) * 2;
  return aspect === '1:1' ? { width: short, height: short } : aspect === '9:16' ? { width: short, height: long } : { width: long, height: short };
}

/**
 * Splits subtitle text into short phrases and spreads them over the REAL audio length, weighted by characters.
 * This is proportional timing, not forced alignment: good enough for pacing, not word-exact.
 */
export function buildSubtitleCues(text: string, audioMs: number, maxWords = 4, maxChars = 30) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || audioMs <= 0) return [];
  const chunks: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    if (cur.length && (cur.length >= maxWords || [...cur, w].join(' ').length > maxChars)) { chunks.push(cur); cur = [w]; } else cur.push(w);
  }
  if (cur.length) chunks.push(cur);
  const weights = chunks.map(c => c.join(' ').length + 2);
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = 0;
  return chunks.map((c, i) => {
    const start = Math.round(t); t += (audioMs * weights[i]) / sum;
    return { text: c.join(' '), startMs: start, endMs: i === chunks.length - 1 ? audioMs : Math.round(t) };
  });
}

export function buildTimeline(o: { scenes: SceneInput[]; fps: number; width: number; height: number; title?: string | null }): Timeline {
  const { fps } = o;
  const f = (ms: number) => Math.round((ms * fps) / 1000);
  const starts: number[] = []; let acc = 0;
  for (const s of o.scenes) { starts.push(f(acc)); acc += s.sceneMs; } // cumulative rounding: no drift across scenes
  const total = f(acc);
  const scenes = o.scenes.map((s, i): TimelineScene => {
    const start = starts[i], end = i + 1 < o.scenes.length ? starts[i + 1] : total, dur = end - start;
    const prev = o.scenes[i - 1];
    const gapPrev = prev ? f(prev.sceneMs - prev.audioMs) : 0; // the previous scene's silent tail is the room for the transition
    const tf = prev && prev.transition !== 'cut' ? Math.max(0, Math.min(Math.round(fps * 0.3), gapPrev - 2, dur)) : 0;
    let clip: TimelineScene['clip'] = null;
    if (s.clip) {
      const rate = Math.min(2, Math.max(0.5, s.clip.ms / s.sceneMs));
      clip = { src: s.clip.url, playbackRate: rate, durationFrames: Math.min(dur, Math.round(f(s.clip.ms) / rate)) };
    }
    return {
      id: s.id, index: s.index, startFrame: start, durationFrames: dur, cameraMove: s.cameraMove,
      transitionIn: { type: tf > 0 ? prev!.transition : 'cut', frames: tf },
      image: s.imageUrl, clip,
      audio: s.audioUrl ? { src: s.audioUrl, durationFrames: Math.min(dur, Math.ceil((s.audioMs * fps) / 1000)) } : null,
      cues: buildSubtitleCues(s.subtitleText, s.audioMs).map(c => ({ text: c.text, startFrame: Math.min(dur - 1, f(c.startMs)), endFrame: Math.min(dur, Math.max(f(c.startMs) + 1, f(c.endMs))) })),
    };
  });
  return { fps, width: o.width, height: o.height, durationInFrames: total, title: o.title ?? null, style: { accent: '#8b5cf6', progressBar: true }, scenes };
}
