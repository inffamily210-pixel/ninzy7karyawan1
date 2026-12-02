import { providerHttpError } from '../llm/errors';
import { extFor, openAiSize, sniffMime } from './sniff';
import { GeneratedMedia, ImageProvider } from './types';

export class OpenAiImageProvider implements ImageProvider {
  name = 'openai';
  supportsReferences = true;
  constructor(private key: string, public model: string, private base = 'https://api.openai.com/v1') {}

  async generate(req: Parameters<ImageProvider['generate']>[0]): Promise<GeneratedMedia> {
    const size = openAiSize(req.aspectRatio); // native sizes are 1:1, 2:3, 3:2; the renderer crops to the exact aspect
    const signal = AbortSignal.timeout(240_000);
    let r: Response;
    if (req.references?.length) {
      const f = new FormData();
      f.append('model', this.model); f.append('prompt', req.prompt); f.append('size', size);
      req.references.forEach((ref, i) => f.append('image[]', new Blob([new Uint8Array(ref.bytes)], { type: ref.mime }), `ref${i}.${extFor(ref.mime)}`));
      r = await fetch(`${this.base}/images/edits`, { method: 'POST', headers: { authorization: `Bearer ${this.key}` }, body: f, signal });
    } else {
      r = await fetch(`${this.base}/images/generations`, {
        method: 'POST', headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, prompt: req.prompt, size, n: 1 }), signal });
    }
    if (!r.ok) throw providerHttpError('openai-images', r.status, await r.text().catch(() => ''));
    const b64 = ((await r.json()) as any).data?.[0]?.b64_json;
    if (!b64) throw new Error('OpenAI returned no image data');
    const bytes = Buffer.from(b64, 'base64');
    return { bytes, mime: sniffMime(bytes) ?? 'image/png', meta: { native_size: size, target_aspect: req.aspectRatio, used_references: req.references?.length ?? 0 } };
  }
}
