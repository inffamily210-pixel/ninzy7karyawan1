import { z } from 'zod';
import { LlmProvider, LlmRequest, LlmSource } from './types';

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const a = body.indexOf('{'), b = body.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('No JSON object found in model output');
  return JSON.parse(body.slice(a, b + 1));
}

/** Calls the model, validates against a schema (+ optional semantic check) and feeds problems back for a corrected answer. */
export async function completeJson<T>(
  provider: LlmProvider, req: LlmRequest, schema: z.ZodType<T, z.ZodTypeDef, any>,
  opts: { check?: (v: T) => string | null; maxAttempts?: number } = {},
) {
  const max = opts.maxAttempts ?? 3;
  let messages = [...req.messages];
  const sources: LlmSource[] = [];
  const usage = { input: 0, output: 0 };
  let searched = false, lastProblem = '';
  for (let i = 0; i < max; i++) {
    const res = await provider.complete({ ...req, messages, webSearch: i === 0 ? req.webSearch : false }); // never re-search on repair
    sources.push(...res.sources); searched ||= res.searched;
    usage.input += res.usage.input; usage.output += res.usage.output;
    let problem: string | null;
    try {
      const value = schema.parse(extractJson(res.text));
      problem = opts.check?.(value) ?? null;
      if (!problem) return { value, sources, searched, usage, attempts: i + 1 };
    } catch (e) {
      problem = e instanceof z.ZodError ? e.issues.map(x => `${x.path.join('.')}: ${x.message}`).join('; ') : (e as Error).message;
    }
    lastProblem = problem;
    messages = [...messages, { role: 'assistant', content: res.text || '(empty)' }, { role: 'user', content: `Your answer was rejected: ${problem}\nReturn the corrected, complete JSON only.` }];
  }
  throw new Error(`Model output still invalid after ${max} attempts: ${lastProblem}`);
}
