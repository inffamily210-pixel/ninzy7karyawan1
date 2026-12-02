/**
 * Reconciles scene length with the REAL audio length: a scene lasts as long as its narration plus a breathing pause.
 * The pause is also the room the visual transition into the next scene uses, so audio is never cut.
 */
export function reconcileDurations(audioMs: number[], o: { padMs?: number; tailMs?: number; minMs?: number } = {}) {
  const pad = o.padMs ?? 400, tail = o.tailMs ?? 700, min = o.minMs ?? 1500;
  const sceneMs = audioMs.map((a, i) => Math.max(min, a + (i === audioMs.length - 1 ? tail : pad)));
  return { sceneMs, totalMs: sceneMs.reduce((x, y) => x + y, 0) };
}
