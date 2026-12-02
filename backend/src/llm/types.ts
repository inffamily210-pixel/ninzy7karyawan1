export interface LlmMessage { role: 'user' | 'assistant'; content: string }
export interface LlmRequest { model: string; system: string; messages: LlmMessage[]; maxTokens?: number; webSearch?: boolean }
export interface LlmSource { title: string; url: string }
export interface LlmResponse { text: string; sources: LlmSource[]; searched: boolean; usage: { input: number; output: number } }
export interface LlmProvider {
  name: string;
  supportsWebSearch: boolean;
  complete(req: LlmRequest): Promise<LlmResponse>;
}
