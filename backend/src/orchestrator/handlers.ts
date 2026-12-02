export interface HandlerContext {
  task: any; project: any; employee: any; systemPrompt: string;
  inputs: Record<string, unknown>; // outputs of the tasks this one depends on, keyed by kind
  log: (level: 'info' | 'warn' | 'error', message: string, meta?: object) => Promise<unknown>;
}
export type Handler = (ctx: HandlerContext) => Promise<unknown>;

/** Throw this for permanent failures (bad config, provider rejected the request): no retries. */
export class NonRetryableError extends Error {}

const DEFAULT_TIMEOUT_MS = 10 * 60_000;
const registry = new Map<string, { handler: Handler; timeoutMs: number }>();
export const registerHandler = (kind: string, handler: Handler, opts: { timeoutMs?: number } = {}) => {
  registry.set(kind, { handler, timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS });
};
export const getHandler = (kind: string) => registry.get(kind)?.handler;
export const getTimeoutMs = (kind: string) => registry.get(kind)?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
