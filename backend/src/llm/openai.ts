import { providerHttpError } from './errors';
import { LlmProvider, LlmRequest, LlmResponse } from './types';

/** Any OpenAI-compatible /chat/completions endpoint. No web search: callers must treat results as unverified. */
export class OpenAiCompatibleProvider implements LlmProvider {
  name = 'openai-compatible';
  supportsWebSearch = false;
  constructor(private apiKey: string, private baseUrl: string) {}

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const r = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model: req.model, max_tokens: req.maxTokens ?? 4096, messages: [{ role: 'system', content: req.system }, ...req.messages] }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!r.ok) throw providerHttpError(this.name, r.status, await r.text().catch(() => ''));
    const j: any = await r.json();
    return { text: j.choices?.[0]?.message?.content ?? '', sources: [], searched: false, usage: { input: j.usage?.prompt_tokens ?? 0, output: j.usage?.completion_tokens ?? 0 } };
  }
}
