import { describe, expect, it } from 'vitest';
import { openAiSize, sniffMime } from '../src/media/sniff';
import { checkStoryboard, composeScenePrompt, plannedDurationMs, referenceHash, Storyboard, storyboardSchema } from '../src/production/storyboard';
import { mapLimit } from '../src/util/pool';

const sg: Storyboard['style_guide'] = {
  visual_style: 'flat illustration', color_palette: ['#112233', '#ffaa00'], lighting: 'soft', mood: 'warm',
  characters: [{ name: 'Mira', description: 'a girl with a red scarf and round glasses' }], environments: [{ name: 'Cafe', description: 'a tiny cafe with green walls' }],
};
const scene = (o: Partial<Storyboard['scenes'][number]> = {}): Storyboard['scenes'][number] =>
  ({ visual_prompt: 'Mira drinks coffee by the window', camera: 'slow push in', camera_move: 'push_in', lighting: '', transition: 'cut', characters: ['mira'], environment: 'Cafe', ...o });

describe('storyboard logic', () => {
  it('requires one scene per script scene and defined characters/environments', () => {
    const sb = { style_guide: sg, scenes: [scene(), scene()] };
    expect(checkStoryboard(sb, 2)).toBeNull();
    expect(checkStoryboard(sb, 3)).toMatch(/3 scenes/);
    expect(checkStoryboard({ ...sb, scenes: [scene({ characters: ['Ghost'] }), scene()] }, 2)).toMatch(/Ghost/);
    expect(checkStoryboard({ ...sb, scenes: [scene({ environment: 'Moon' }), scene()] }, 2)).toMatch(/Moon/);
  });
  it('inserts character and environment descriptions verbatim into every scene prompt', () => {
    const p = composeScenePrompt(sg, scene());
    expect(p).toContain('a girl with a red scarf and round glasses');
    expect(p).toContain('a tiny cafe with green walls');
    expect(p).toContain('#112233');
    expect(p).toMatch(/No text/);
  });
  it('invalidates a reference only when its description or the style changes', () => {
    const e = sg.characters[0];
    expect(referenceHash(sg, e)).toBe(referenceHash({ ...sg, lighting: 'harsh' }, e)); // lighting is per-scene, not part of identity
    expect(referenceHash(sg, e)).not.toBe(referenceHash(sg, { ...e, description: 'a boy in a blue hat' }));
    expect(referenceHash(sg, e)).not.toBe(referenceHash({ ...sg, visual_style: 'photoreal' }, e));
  });
  it('validates the schema and plans durations', () => {
    expect(storyboardSchema.safeParse({ style_guide: sg, scenes: [scene(), scene()] }).success).toBe(true);
    expect(storyboardSchema.safeParse({ style_guide: { ...sg, color_palette: ['red', 'blue'] }, scenes: [scene(), scene()] }).success).toBe(false);
    expect(plannedDurationMs(0.5)).toBe(2000);
    expect(plannedDurationMs(6.4)).toBe(6400);
  });
});

describe('media helpers', () => {
  it('identifies real media by magic bytes and rejects error pages', () => {
    const pad = (b: number[]) => Buffer.from([...b, ...Array(16).fill(0)]);
    expect(sniffMime(pad([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png');
    expect(sniffMime(pad([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(sniffMime(Buffer.from('<html><body>Bad gateway</body></html>'))).toBeNull();
  });
  it('maps aspect ratios to native OpenAI sizes', () => {
    expect([openAiSize('9:16'), openAiSize('16:9'), openAiSize('1:1')]).toEqual(['1024x1536', '1536x1024', '1024x1024']);
  });
});

describe('mapLimit', () => {
  it('respects the concurrency limit and keeps order', async () => {
    let active = 0, peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5], 2, async x => { active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 5)); active--; return x * 2; });
    expect(out).toEqual([2, 4, 6, 8, 10]); expect(peak).toBe(2);
  });
  it('stops starting new work after a failure', async () => {
    const started: number[] = [];
    await expect(mapLimit([1, 2, 3, 4, 5, 6], 1, async x => { started.push(x); if (x === 2) throw new Error('boom'); return x; })).rejects.toThrow('boom');
    expect(started).toEqual([1, 2]);
  });
});
