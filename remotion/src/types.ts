// Keep in sync with backend/src/render/timeline.ts. (`type` aliases, not interfaces, so they satisfy Remotion's props constraint.)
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
