import { NonRetryableError } from '../orchestrator/handlers';

/** Rate limits / timeouts / 5xx are worth retrying; auth, billing and bad-request errors are not. */
export function providerHttpError(provider: string, status: number, body: string) {
  const msg = `${provider} API ${status}: ${body.slice(0, 300)}`;
  return [408, 409, 425, 429].includes(status) || status >= 500 ? new Error(msg) : new NonRetryableError(msg);
}
