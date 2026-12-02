import { providerHttpError } from '../llm/errors';
import { NonRetryableError } from '../orchestrator/handlers';
import { clamp, TtsProvider, TtsRequest, TtsResult } from './types';

export class ElevenLabsTts implements TtsProvider {
  name = 'elevenlabs';
  constructor(private key: string, public model: string, private defaultVoice?: string) {}
  async synthesize(req: TtsRequest): Promise<TtsResult> {
    const voice = req.voice || this.defaultVoice;
    if (!voice) throw new NonRetryableError('ElevenLabs needs a voice id: set ELEVENLABS_VOICE_ID or the project narrator voice');
    const speed = clamp(req.speed, 0.7, 1.2); // ElevenLabs range; tone is preset (free-text instructions are not supported)
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: 'POST', headers: { 'xi-api-key': this.key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text: req.text, model_id: this.model, voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3, speed } }),
      signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw providerHttpError('elevenlabs', r.status, await r.text().catch(() => ''));
    return { bytes: Buffer.from(await r.arrayBuffer()), mime: 'audio/mpeg', voice, meta: { speed } };
  }
}
