import { z } from 'zod';
import { LlmSource } from '../llm/types';

export const researchSchema = z.object({
  trends: z.array(z.object({ topic: z.string(), summary: z.string(), source_url: z.string().optional() })).max(10).default([]),
  audience_insights: z.string(),
  ideas: z.array(z.object({
    title: z.string().min(3), concept: z.string().min(10), target_audience: z.string().min(3),
    score: z.number().min(0).max(10), reasoning: z.string(),
  })).min(3).max(10),
  selected_index: z.number().int().min(0),
  selection_reasoning: z.string(),
  gaps: z.array(z.string()).default([]),
}).refine(r => r.selected_index < r.ideas.length, { message: 'selected_index is out of range', path: ['selected_index'] });

export const scriptSchema = z.object({
  concept: z.string().min(10), target_audience: z.string().min(3), hook: z.string().min(3),
  scenes: z.array(z.object({
    description: z.string().min(5), narration_text: z.string().min(1),
    audio_instructions: z.string().default(''), subtitle_text: z.string().min(1),
  })).min(2).max(30),
  dialogue: z.array(z.object({ scene: z.number().int().min(1), speaker: z.string().min(1), line: z.string().min(1) })).default([]),
  ending: z.string().min(3), cta: z.string().min(3),
});

const normUrl = (u: string) => { try { const x = new URL(u); x.hash = ''; return (x.origin + x.pathname.replace(/\/$/, '') + x.search).toLowerCase(); } catch { return ''; } };

/** A cited URL is kept only if the search tool actually returned it; anything else is treated as hallucinated. */
export function filterTrendSources<T extends { source_url?: string }>(trends: T[], sources: LlmSource[]) {
  const allowed = new Set(sources.map(s => normUrl(s.url)));
  let dropped = 0;
  const out = trends.map(t => {
    if (t.source_url && !allowed.has(normUrl(t.source_url))) { dropped++; return { ...t, source_url: undefined }; }
    return t;
  });
  return { trends: out, dropped };
}
export const uniqueSources = (s: LlmSource[]) => [...new Map(s.map(x => [normUrl(x.url), x])).values()];
