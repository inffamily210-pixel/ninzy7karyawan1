import path from 'path';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, renderMedia, renderStill, selectComposition } from '@remotion/renderer';
import { config } from '../config';
import { Timeline } from './timeline';

let serveUrl: Promise<string> | undefined;
const entry = () => config.REMOTION_ENTRY || path.resolve(__dirname, '../../../remotion/src/index.ts');

/** The bundle is built once per worker process and reused. */
const getServeUrl = () => (serveUrl ??= bundle({ entryPoint: entry() }));

export async function renderTimeline(t: Timeline, o: { outFile: string; thumbFile: string; thumbFrame: number; onProgress?: (p: number) => void }) {
  await ensureBrowser();
  const url = await getServeUrl();
  const inputProps = t as unknown as Record<string, unknown>;
  const composition = await selectComposition({ serveUrl: url, id: 'Studio', inputProps });
  await renderMedia({
    composition, serveUrl: url, codec: 'h264', outputLocation: o.outFile, inputProps, crf: 18, pixelFormat: 'yuv420p',
    concurrency: config.REMOTION_CONCURRENCY ?? null, onProgress: ({ progress }) => o.onProgress?.(progress),
  });
  await renderStill({ composition, serveUrl: url, output: o.thumbFile, inputProps, frame: o.thumbFrame, imageFormat: 'jpeg' });
}
