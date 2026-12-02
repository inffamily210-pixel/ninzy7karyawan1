import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, Sequence, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { cameraTransform } from './camera';
import type { Cue, TimelineScene } from './types';

const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";

export const SceneView: React.FC<{ scene: TimelineScene }> = ({ scene }) => {
  const frame = useCurrentFrame();
  const inF = scene.transitionIn.frames;
  const total = scene.durationFrames + inF;
  const p = interpolate(frame, [0, Math.max(1, total - 1)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const tIn = inF > 0 ? interpolate(frame, [0, inF], [0, 1], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) }) : 1;
  const wrap: React.CSSProperties = {};
  if (scene.transitionIn.type === 'fade') wrap.opacity = tIn;
  if (scene.transitionIn.type === 'slide') wrap.transform = `translateX(${(1 - tIn) * 100}%)`;
  if (scene.transitionIn.type === 'zoom') { wrap.opacity = tIn; wrap.transform = `scale(${1.25 - 0.25 * tIn})`; }
  const fill: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'cover' };
  return (
    <AbsoluteFill style={wrap}>
      <AbsoluteFill style={{ transform: cameraTransform(scene.cameraMove, p), transformOrigin: 'center' }}>
        {scene.image && <Img src={scene.image} style={fill} />}
      </AbsoluteFill>
      {scene.clip && (
        <Sequence from={inF} durationInFrames={Math.max(1, scene.clip.durationFrames)}>
          <OffthreadVideo src={scene.clip.src} playbackRate={scene.clip.playbackRate} muted style={fill} />
        </Sequence>
      )}
    </AbsoluteFill>
  );
};

export const Subtitles: React.FC<{ cues: Cue[] }> = ({ cues }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const cue = cues.find(c => frame >= c.startFrame && frame < c.endFrame);
  if (!cue) return null;
  const s = spring({ frame: frame - cue.startFrame, fps, config: { damping: 12, stiffness: 200 }, durationInFrames: 8 });
  const portrait = height > width; // keep clear of the platform UI at the bottom of vertical video
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: portrait ? '22%' : '9%', paddingLeft: '8%', paddingRight: '8%' }}>
      <div style={{
        transform: `scale(${0.85 + 0.15 * s})`, opacity: s, fontFamily: FONT, fontWeight: 800, fontSize: width * (portrait ? 0.068 : 0.04),
        color: '#fff', textAlign: 'center', lineHeight: 1.15, padding: '0.25em 0.6em', borderRadius: '0.5em',
        background: 'rgba(0,0,0,0.5)', WebkitTextStroke: `${Math.max(1, width * 0.002)}px rgba(0,0,0,0.8)`,
      }}>{cue.text}</div>
    </AbsoluteFill>
  );
};

export const TitleCard: React.FC<{ text: string; accent: string }> = ({ text, accent }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const inS = spring({ frame, fps, config: { damping: 14 } });
  const out = interpolate(frame, [fps * 2, fps * 2.4], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ alignItems: 'center', paddingTop: '10%', opacity: out }}>
      <div style={{ transform: `translateY(${(1 - inS) * -60}px)`, fontFamily: FONT, fontWeight: 900, fontSize: width * 0.08, color: '#fff', background: accent, padding: '0.2em 0.6em', borderRadius: '0.4em' }}>{text}</div>
    </AbsoluteFill>
  );
};

export const ProgressBar: React.FC<{ progress: number; accent: string }> = ({ progress, accent }) => (
  <div style={{ position: 'absolute', top: 0, left: 0, height: '0.6%', width: `${Math.min(1, Math.max(0, progress)) * 100}%`, background: accent }} />
);
