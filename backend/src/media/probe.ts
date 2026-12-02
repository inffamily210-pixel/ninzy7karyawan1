import { parseBuffer } from 'music-metadata';

/** Real duration read from the file itself; never guessed from text. */
export async function probeDurationMs(bytes: Buffer, mimeType?: string): Promise<number> {
  const m = await parseBuffer(bytes, { mimeType }, { duration: true });
  const d = m.format.duration;
  if (!d || !isFinite(d) || d <= 0) throw new Error('Could not read the media duration');
  return Math.round(d * 1000);
}
