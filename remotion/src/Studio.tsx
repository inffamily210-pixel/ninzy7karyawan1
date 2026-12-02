import React from 'react';
import { AbsoluteFill, Audio, Sequence, useCurrentFrame } from 'remotion';
import { ProgressBar, SceneView, Subtitles, TitleCard } from './parts';
import type { Timeline } from './types';

/** Visual layers per scene (overlapping for transitions), then voiceovers, subtitles, title and progress on top. */
export const Studio: React.FC<Timeline> = t => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ backgroundColor: '#000' }}>
      {t.scenes.map(s => (
        <Sequence key={s.id} from={s.startFrame - s.transitionIn.frames} durationInFrames={s.durationFrames + s.transitionIn.frames}>
          <SceneView scene={s} />
        </Sequence>
      ))}
      {t.scenes.map(s => s.audio && (
        <Sequence key={`a${s.id}`} from={s.startFrame} durationInFrames={Math.max(1, s.audio.durationFrames)}><Audio src={s.audio.src} /></Sequence>
      ))}
      {t.scenes.map(s => (
        <Sequence key={`c${s.id}`} from={s.startFrame} durationInFrames={s.durationFrames}><Subtitles cues={s.cues} /></Sequence>
      ))}
      {t.title && <TitleCard text={t.title} accent={t.style.accent} />}
      {t.style.progressBar && <ProgressBar progress={frame / Math.max(1, t.durationInFrames - 1)} accent={t.style.accent} />}
    </AbsoluteFill>
  );
};
