// Requests to the Google Calendar API with retry. Bulk sync often hit
// 429/403 (rateLimitExceeded) and transient 5xx, and the person
// had to click "sync" several times. Here we retry with
// exponential backoff (respecting Retry-After) before raising an error.
import { GOOGLE_API_TIMEOUT_MS } from '../common/http-resilience.constants';

export const GOOGLE_MAX_RETRIES = 4;
export const GOOGLE_RETRY_BASE_MS = 500;
export const GOOGLE_RETRY_MAX_MS = 8_000;
// A request that hit the timeout is only retried this many times: a hung
// Google would make each operation wait GOOGLE_MAX_RETRIES timeouts and the
// whole sync take almost an hour.
export const GOOGLE_MAX_TIMEOUT_RETRIES = 1;
const TIMEOUT_ERROR_NAME = 'TimeoutError';

const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR_MIN = 500;
const MS_PER_SECOND = 1000;
// 403 is only retryable when it is a rate limit (not a missing permission).
const RATE_LIMIT_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded'];

type Sleep = (ms: number) => Promise<void>;
const defaultSleep: Sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function isRetryable(res: Response): Promise<boolean> {
  if (res.status === HTTP_TOO_MANY_REQUESTS) return true;
  if (res.status >= HTTP_SERVER_ERROR_MIN) return true;
  if (res.status !== HTTP_FORBIDDEN) return false;
  // clone(): the caller can still read the body of the final response.
  const body = await res
    .clone()
    .text()
    .catch(() => '');
  return RATE_LIMIT_REASONS.some((reason) => body.includes(reason));
}

export function retryDelayMs(
  attempt: number,
  retryAfter: string | null,
  random = Math.random,
): number {
  const seconds = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * MS_PER_SECOND, GOOGLE_RETRY_MAX_MS);
  }
  const exponential = GOOGLE_RETRY_BASE_MS * 2 ** attempt;
  // Jitter: parallel requests do not all hit again at the same time.
  return Math.min(
    exponential + random() * GOOGLE_RETRY_BASE_MS,
    GOOGLE_RETRY_MAX_MS,
  );
}

const isTimeoutError = (error: unknown): boolean =>
  (error as { name?: string } | null)?.name === TIMEOUT_ERROR_NAME;

export async function googleFetch(
  url: string,
  init: RequestInit,
  sleep: Sleep = defaultSleep,
): Promise<Response> {
  let timeouts = 0;
  for (let attempt = 0; ; attempt++) {
    const isLast = attempt >= GOOGLE_MAX_RETRIES;
    let res: Response;
    try {
      // New timeout on each attempt: a hung request does not stall the sync.
      res = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
      });
    } catch (error) {
      // Network failure: retry; on the last attempt propagate. Timeout: at
      // most GOOGLE_MAX_TIMEOUT_RETRIES repetitions.
      if (isTimeoutError(error) && timeouts++ >= GOOGLE_MAX_TIMEOUT_RETRIES) {
        throw error;
      }
      if (isLast) throw error;
      await sleep(retryDelayMs(attempt, null));
      continue;
    }
    if (isLast || !(await isRetryable(res))) return res;
    await sleep(retryDelayMs(attempt, res.headers.get('retry-after')));
  }
}
