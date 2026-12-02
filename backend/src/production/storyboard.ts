import { createHash } from 'crypto';
import { z } from 'zod';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const entity = z.object({ name: z.string().min(1).max(60), description: z.string().min(10) });

export const storyboardSchema = z.object({
  style_guide: z.object({
    visual_style: z.string().min(3), color_palette: z.array(hex).min(2).max(8), lighting: z.string().min(3), mood: z.string().min(3),
    characters: z.array(entity).max(4).default([]), environments: z.array(entity).max(4).default([]),
  }),
  scenes: z.array(z.object({
    visual_prompt: z.string().min(10), camera: z.string().min(3),
    camera_move: z.enum(['static', 'push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down']),
    lighting: z.string().default(''), transition: z.enum(['cut', 'fade', 'slide', 'zoom']),
    characters: z.array(z.string()).default([]), environment: z.string().nullable().default(null),
  })).min(2).max(30),
});
export type Storyboard = z.infer<typeof storyboardSchema>;
export type StyleGuide = Storyboard['style_guide'];
export type SceneSpec = Storyboard['scenes'][number];

const eq = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function checkStoryboard(sb: Storyboard, scriptSceneCount: number): string | null {
  if (sb.scenes.length !== scriptSceneCount) return `The script has ${scriptSceneCount} scenes but you returned ${sb.scenes.length}. Return exactly one storyboard scene per script scene, in order.`;
  const chars = sb.style_guide.characters.map(c => c.name), envs = sb.style_guide.environments.map(e => e.name);
  for (const [i, s] of sb.scenes.entries()) {
    const badChar = s.characters.find(n => !chars.some(c => eq(c, n)));
    if (badChar) return `Scene ${i + 1} uses character "${badChar}" which is not defined in style_guide.characters.`;
    if (s.environment && !envs.some(e => eq(e, s.environment!))) return `Scene ${i + 1} uses environment "${s.environment}" which is not defined in style_guide.environments.`;
  }
  return null;
}

const palette = (sg: StyleGuide) => sg.color_palette.join(', ');

/** Character/environment descriptions are inserted VERBATIM into every scene prompt: that is the consistency mechanism. */
export function composeScenePrompt(sg: StyleGuide, s: SceneSpec): string {
  const chars = s.characters.map(n => sg.characters.find(c => eq(c.name, n))).filter(Boolean) as { name: string; description: string }[];
  const env = s.environment ? sg.environments.find(e => eq(e.name, s.environment!)) : undefined;
  return [
    `Style: ${sg.visual_style}. Mood: ${sg.mood}. Lighting: ${s.lighting || sg.lighting}.`,
    `Color palette: ${palette(sg)}.`,
    chars.length ? `Characters (keep exactly as described): ${chars.map(c => `${c.name}: ${c.description}`).join(' | ')}` : '',
    env ? `Environment: ${env.name}: ${env.description}` : '',
    `Shot: ${s.visual_prompt}`, `Camera: ${s.camera}`,
    'No text, captions, logos or watermarks. Keep the main subject centered with generous margins.',
  ].filter(Boolean).join('\n');
}

export const composeReferencePrompt = (sg: StyleGuide, type: 'character' | 'environment', e: { name: string; description: string }) =>
  `Style: ${sg.visual_style}. Color palette: ${palette(sg)}. Reference image of the ${type} "${e.name}": ${e.description}. Neutral composition showing the full design clearly, consistent and reusable across scenes. No text, logos or watermarks.`;

/** Changes when the entity or the global style changes, which invalidates the stored reference. */
export const referenceHash = (sg: StyleGuide, e: { name: string; description: string }) =>
  createHash('sha256').update(JSON.stringify([sg.visual_style, sg.color_palette, e.name, e.description])).digest('hex').slice(0, 32);

/** Planned duration from the estimated speech time; Phase 6 replaces it with the real audio duration. */
export const plannedDurationMs = (estSec: number) => Math.max(2000, Math.round(estSec * 1000));
