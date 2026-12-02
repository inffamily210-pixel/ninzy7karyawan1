import { config } from '../config';
import { NonRetryableError } from '../orchestrator/handlers';
import { AnthropicProvider } from './anthropic';
import { OpenAiCompatibleProvider } from './openai';
import { LlmProvider } from './types';

let cached: LlmProvider | undefined;

/** Swap providers via env only; handlers never import a concrete provider. */
export function getProvider(): LlmProvider {
  if (cached) return cached;
  if (config.LLM_PROVIDER === 'anthropic') {
    if (!config.ANTHROPIC_API_KEY) throw new NonRetryableError('ANTHROPIC_API_KEY is not set');
    return (cached = new AnthropicProvider(config.ANTHROPIC_API_KEY, config.LLM_BASE_URL || undefined));
  }
  if (!config.LLM_API_KEY || !config.LLM_BASE_URL) throw new NonRetryableError('LLM_API_KEY and LLM_BASE_URL are required for openai-compatible');
  return (cached = new OpenAiCompatibleProvider(config.LLM_API_KEY, config.LLM_BASE_URL));
}
export const modelFor = (employeeModel: string) => config.LLM_MODEL_OVERRIDE || employeeModel;
