export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 500;

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export async function fetchWithRetry(
  input: string | URL | Request,
  init: RequestInit,
  options: RetryOptions = {},
): Promise<Response> {
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS);

  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(input, init);
    if (!isTransientStatus(response.status) || attempt >= maxRetries) {
      return response;
    }

    const jitter = 0.5 + Math.random();
    const delayMs = baseDelayMs * 2 ** attempt * jitter;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}
