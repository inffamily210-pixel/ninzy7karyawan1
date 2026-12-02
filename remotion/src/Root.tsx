import React from 'react';
import { Composition } from 'remotion';
import { Studio } from './Studio';
import type { Timeline } from './types';

const defaults: Timeline = { fps: 30, width: 1080, height: 1920, durationInFrames: 30, title: null, style: { accent: '#8b5cf6', progressBar: true }, scenes: [] };

export const Root: React.FC = () => (
  <Composition
    id="Studio" component={Studio} defaultProps={defaults}
    durationInFrames={defaults.durationInFrames} fps={defaults.fps} width={defaults.width} height={defaults.height}
    // size, fps and length come from the timeline the backend builds from real audio durations
    calculateMetadata={({ props }) => ({ durationInFrames: Math.max(1, props.durationInFrames), fps: props.fps, width: props.width, height: props.height })}
  />
);
