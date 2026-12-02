import { providerHttpError } from '../llm/errors';
import { NonRetryableError } from '../orchestrator/handlers';
import { GeneratedMedia, ImageProvider, VideoProvider } from './types';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Runs an official model (owner/name) and returns its output URLs. Input field names are model-specific. */
async function predict(token: string, model: string, input: Record<string, unknown>, maxMs: number): Promise<string[]> {
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const r = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
    method: 'POST', headers: { ...headers, prefer: 'wait=30' }, body: JSON.stringify({ input }), signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw providerHttpError('replicate', r.status, await r.text().catch(() => ''));
  let p: any = await r.json();
  const deadline = Date.now() + maxMs;
  while (!['succeeded', 'failed', 'canceled'].includes(p.status)) {
    if (Date.now() > deadline) throw new Error('Replicate prediction timed out');
    await sleep(3000);
    const g = await fetch(p.urls.get, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    if (!g.ok) throw providerHttpError('replicate', g.status, await g.text().catch(() => ''));
    p = await g.json();
  }
  if (p.status !== 'succeeded') throw new NonRetryableError(`Replicate prediction ${p.status}: ${p.error ?? 'no detail'}`);
  const out = (Array.isArray(p.output) ? p.output : [p.output]).filter((x: unknown) => typeof x === 'string') as string[];
  if (!out.length) throw new Error('Replicate returned no output');
  return out;
}

async function download(url: string): Promise<{ bytes: Buffer; mime: string }> {
  const r = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new Error(`Could not download generated media (${r.status})`);
  return { bytes: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') ?? 'application/octet-stream' };
}

export class ReplicateImageProvider implements ImageProvider {
  name = 'replicate';
  supportsReferences = false; // consistency comes from verbatim descriptions in the prompt
  constructor(private token: string, public model: string) {}
  async generate(req: Parameters<ImageProvider['generate']>[0]): Promise<GeneratedMedia> {
    const [url] = await predict(this.token, this.model, { prompt: req.prompt, aspect_ratio: req.aspectRatio }, 5 * 60_000);
    const d = await download(url);
    return { ...d, meta: { target_aspect: req.aspectRatio } };
  }
}

export class ReplicateVideoProvider implements VideoProvider {
  name = 'replicate';
  constructor(private token: string, public model: string, private imageField: string, private extra: Record<string, unknown>) {}
  async generate(req: Parameters<VideoProvider['generate']>[0]): Promise<GeneratedMedia> {
    const dataUri = `data:${req.image.mime};base64,${req.image.bytes.toString('base64')}`;
    const [url] = await predict(this.token, this.model,
      { prompt: req.prompt, [this.imageField]: dataUri, duration: req.durationSec, aspect_ratio: req.aspectRatio, ...this.extra }, 12 * 60_000);
    const d = await download(url);
    return { ...d, meta: { target_aspect: req.aspectRatio, requested_duration_sec: req.durationSec } };
  }
}
