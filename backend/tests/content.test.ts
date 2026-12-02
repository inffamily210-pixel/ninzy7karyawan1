import { describe, expect, it } from 'vitest';
import { checkScript, estimateSpeakingSec } from '../src/content/duration';
import { filterTrendSources, researchSchema, scriptSchema } from '../src/content/schemas';
import { completeJson, extractJson } from '../src/llm/json';
import { LlmProvider } from '../src/llm/types';
import { z } from 'zod';

const words = (n: number) => Array(n).fill('word').join(' ');
const fake = (texts: string[]): LlmProvider & { calls: number } => {
  const p: any = { name: 'fake', supportsWebSearch: false, calls: 0, complete: async () => ({ text: texts[p.calls++], sources: [], searched: false, usage: { input: 1, output: 1 } }) };
  return p;
};

describe('duration', () => {
  it('estimates speech time from word counts per language', () => {
    expect(estimateSpeakingSec(words(25), 'en')).toBe(10);
    expect(estimateSpeakingSec(words(22), 'id')).toBe(10);
  });
  it('rejects scripts that are too long/short, miss the hook, or reference missing scenes', () => {
    const ok = { hook: 'stop scrolling now', scenes: [{ narration_text: `Stop scrolling now ${words(22)}` }, { narration_text: words(25) }], dialogue: [] };
    expect(checkScript(ok, 'en', 20)).toBeNull();
    expect(checkScript(ok, 'en', 60)).toMatch(/Lengthen/);
    expect(checkScript(ok, 'en', 5)).toMatch(/Shorten/);
    expect(checkScript({ ...ok, hook: 'something else entirely' }, 'en', 20)).toMatch(/hook/);
    expect(checkScript({ ...ok, dialogue: [{ scene: 9 }] }, 'en', 20)).toMatch(/scene/);
  });
});

describe('json extraction + repair loop', () => {
  it('extracts JSON from fences and prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":2} thanks')).toEqual({ a: 2 });
    expect(() => extractJson('no json')).toThrow();
  });
  const schema = z.object({ n: z.number() });
  it('feeds validation problems back and returns the corrected answer', async () => {
    const p = fake(['not json', '{"n":"x"}', '{"n":3}']);
    const r = await completeJson(p, { model: 'm', system: 's', messages: [{ role: 'user', content: 'go' }] }, schema);
    expect(r.value.n).toBe(3); expect(r.attempts).toBe(3);
  });
  it('applies the semantic check and gives up after max attempts', async () => {
    const p = fake(['{"n":1}', '{"n":1}']);
    await expect(completeJson(p, { model: 'm', system: 's', messages: [{ role: 'user', content: 'go' }] }, schema, { check: () => 'too small', maxAttempts: 2 })).rejects.toThrow(/too small/);
  });
});

describe('source verification + schemas', () => {
  it('drops cited URLs the search tool never returned', () => {
    const r = filterTrendSources(
      [{ source_url: 'https://a.com/x/' }, { source_url: 'https://made-up.com/p' }, {}],
      [{ title: 'A', url: 'https://a.com/x#frag' }]);
    expect(r.dropped).toBe(1);
    expect(r.trends[0].source_url).toBeDefined();
    expect(r.trends[1].source_url).toBeUndefined();
  });
  const idea = { title: 'Idea one', concept: 'A concept that is long enough', target_audience: 'teens', score: 8, reasoning: 'because' };
  it('validates research output', () => {
    const base = { audience_insights: 'x', ideas: [idea, idea, idea], selected_index: 0, selection_reasoning: 'y' };
    expect(researchSchema.safeParse(base).success).toBe(true);
    expect(researchSchema.safeParse({ ...base, selected_index: 5 }).success).toBe(false);
    expect(researchSchema.safeParse({ ...base, ideas: [idea] }).success).toBe(false);
  });
  it('requires at least two scenes in a script', () => {
    const scene = { description: 'a scene here', narration_text: 'hello', subtitle_text: 'hello' };
    const base = { concept: 'a concept long enough', target_audience: 'all', hook: 'hello', scenes: [scene, scene], ending: 'the end', cta: 'follow' };
    expect(scriptSchema.safeParse(base).success).toBe(true);
    expect(scriptSchema.safeParse({ ...base, scenes: [scene] }).success).toBe(false);
  });
});
