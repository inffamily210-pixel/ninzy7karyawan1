export type Lang = 'en' | 'id';
export const WORDS_PER_SEC: Record<Lang, number> = { en: 2.5, id: 2.2 };
export const countWords = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export const estimateSpeakingSec = (text: string, lang: Lang) => Math.round((countWords(text) / WORDS_PER_SEC[lang]) * 10) / 10;

const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

/** Returns a problem description (fed back to the model) or null when the script is acceptable. */
export function checkScript(
  s: { hook: string; scenes: { narration_text: string }[]; dialogue: { scene: number }[] },
  lang: Lang, targetSec: number, tolerance = 0.2,
): string | null {
  const total = s.scenes.reduce((a, x) => a + estimateSpeakingSec(x.narration_text, lang), 0);
  const lo = targetSec * (1 - tolerance), hi = targetSec * (1 + tolerance);
  if (total < lo || total > hi)
    return `Spoken narration is about ${total.toFixed(0)}s but the target is ${targetSec}s (allowed ${lo.toFixed(0)}-${hi.toFixed(0)}s at ~${WORDS_PER_SEC[lang]} words/s). ${total > hi ? 'Shorten' : 'Lengthen'} the narration.`;
  if (!norm(s.scenes[0].narration_text).includes(norm(s.hook))) return 'The hook text must appear verbatim in the first scene narration_text.';
  if (s.dialogue.some(d => d.scene > s.scenes.length)) return 'A dialogue line references a scene that does not exist.';
  return null;
}
