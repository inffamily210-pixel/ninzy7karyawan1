import { providerHttpError } from './errors';
import { LlmProvider, LlmRequest, LlmResponse, LlmSource } from './types';

export class AnthropicProvider implements LlmProvider {
  name = 'anthropic';
  supportsWebSearch = true;
  constructor(private apiKey: string, private baseUrl = 'https://api.anthropic.com') {}

  async complete(req: LlmRequest): Promise<LlmResponse> {
    const body: Record<string, unknown> = { model: req.model, max_tokens: req.maxTokens ?? 4096, system: req.system, messages: req.messages };
    if (req.webSearch) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }];
    const r = await fetch(`${this.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(180_000),
    });
    if (!r.ok) throw providerHttpError(this.name, r.status, await r.text().catch(() => ''));
    const j: any = await r.json();
    const blocks: any[] = j.content ?? [];
    const sources: LlmSource[] = [];
    let searched = false;
    for (const b of blocks) {
      if (b.type !== 'web_search_tool_result') continue;
      searched = true;
      if (Array.isArray(b.content)) for (const c of b.content) if (c.url) sources.push({ title: c.title ?? c.url, url: c.url });
    }
    return {
      text: blocks.filter(b => b.type === 'text').map(b => b.text).join(''),
      sources, searched, usage: { input: j.usage?.input_tokens ?? 0, output: j.usage?.output_tokens ?? 0 },
    };
  }
}
