import { config } from '../config';
import { NonRetryableError } from '../orchestrator/handlers';
import { OpenAiImageProvider } from './openai';
import { ReplicateImageProvider, ReplicateVideoProvider } from './replicate';
import { ImageProvider, VideoProvider } from './types';

export function getImageProvider(): ImageProvider {
  if (config.IMAGE_PROVIDER === 'openai') {
    if (!config.OPENAI_API_KEY) throw new NonRetryableError('OPENAI_API_KEY is not set (IMAGE_PROVIDER=openai)');
    return new OpenAiImageProvider(config.OPENAI_API_KEY, config.OPENAI_IMAGE_MODEL);
  }
  if (!config.REPLICATE_API_TOKEN || !config.REPLICATE_IMAGE_MODEL) throw new NonRetryableError('REPLICATE_API_TOKEN and REPLICATE_IMAGE_MODEL are required (IMAGE_PROVIDER=replicate)');
  return new ReplicateImageProvider(config.REPLICATE_API_TOKEN, config.REPLICATE_IMAGE_MODEL);
}

/** null = no AI video configured; the renderer will animate stills with camera moves instead. */
export function getVideoProvider(): VideoProvider | null {
  if (config.VIDEO_PROVIDER === 'none') return null;
  if (!config.REPLICATE_API_TOKEN || !config.REPLICATE_VIDEO_MODEL) throw new NonRetryableError('REPLICATE_API_TOKEN and REPLICATE_VIDEO_MODEL are required (VIDEO_PROVIDER=replicate)');
  let extra: Record<string, unknown> = {};
  try { extra = config.REPLICATE_VIDEO_EXTRA ? JSON.parse(config.REPLICATE_VIDEO_EXTRA) : {}; } catch { throw new NonRetryableError('REPLICATE_VIDEO_EXTRA is not valid JSON'); }
  return new ReplicateVideoProvider(config.REPLICATE_API_TOKEN, config.REPLICATE_VIDEO_MODEL, config.REPLICATE_VIDEO_IMAGE_FIELD, extra);
}
