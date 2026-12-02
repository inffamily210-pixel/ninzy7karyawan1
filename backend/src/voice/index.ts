import { config } from '../config';
import { NonRetryableError } from '../orchestrator/handlers';
import { ElevenLabsTts } from './elevenlabs';
import { OpenAiTts } from './openai';
import { TtsProvider } from './types';

export function getTtsProvider(): TtsProvider {
  if (config.TTS_PROVIDER === 'openai') {
    if (!config.OPENAI_API_KEY) throw new NonRetryableError('OPENAI_API_KEY is not set (TTS_PROVIDER=openai)');
    return new OpenAiTts(config.OPENAI_API_KEY, config.TTS_MODEL);
  }
  if (!config.ELEVENLABS_API_KEY) throw new NonRetryableError('ELEVENLABS_API_KEY is not set (TTS_PROVIDER=elevenlabs)');
  return new ElevenLabsTts(config.ELEVENLABS_API_KEY, config.ELEVENLABS_MODEL, config.ELEVENLABS_VOICE_ID);
}
