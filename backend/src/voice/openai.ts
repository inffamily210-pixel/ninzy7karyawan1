import { providerHttpError } from '../llm/errors';
import { clamp, TtsProvider, TtsRequest, TtsResult } from './types';

export class OpenAiTts implements TtsProvider {
  name = 'openai';
  constructor(private key: string, public model: string, private base = 'https://api.openai.com/v1') {}
  async synthesize(req: TtsRequest): Promise<TtsResult> {
    const speed = clamp(req.speed, 0.5, 2);
    const voice = req.voice || 'alloy';
    const body: Record<string, unknown> = { model: this.model, input: req.text, voice, speed, response_format: 'mp3' };
    if (this.model.startsWith('gpt-4o') && req.instructions) body.instructions = req.instructions; // tone/emotion control
    const r = await fetch(`${this.base}/audio/speech`, {
      method: 'POST', headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw providerHttpError('openai-tts', r.status, await r.text().catch(() => ''));
    return { bytes: Buffer.from(await r.arrayBuffer()), mime: 'audio/mpeg', voice, meta: { speed, instructions: Boolean(body.instructions) } };
  }
}
