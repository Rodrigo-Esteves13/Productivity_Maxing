import {
  type ExecutionContext,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import {
  API_KEY_FAILURE_MAX_TRACKED_IPS,
  API_KEY_FAILURE_WINDOW_MS,
  API_KEY_MAX_FAILURES_PER_WINDOW,
} from './dto/auth-limits';

// Header read by ApiKeyStrategy (Express lowercases the names).
export const API_KEY_HEADER = 'x-api-key';

const TOO_MANY_FAILURES_MESSAGE =
  'Too many invalid API key attempts. Try again later.';

interface FailureWindow {
  count: number;
  windowStart: number;
}

/**
 * API key failures per IP, in memory (this instance only, see S-34). An invalid
 * key cost one scrypt per request, with no limit of its own: it was a cheap DoS.
 * Past the ceiling, the guard answers 429 before reaching Passport, so the
 * scrypt does not even run.
 */
export class ApiKeyFailureTracker {
  private readonly failures = new Map<string, FailureWindow>();

  constructor(private readonly now: () => number = Date.now) {}

  isBlocked(ip: string): boolean {
    const entry = this.failures.get(ip);
    if (!entry) return false;
    if (this.now() - entry.windowStart >= API_KEY_FAILURE_WINDOW_MS) {
      this.failures.delete(ip);
      return false;
    }
    return entry.count >= API_KEY_MAX_FAILURES_PER_WINDOW;
  }

  recordFailure(ip: string): void {
    const now = this.now();
    const entry = this.failures.get(ip);
    if (entry && now - entry.windowStart < API_KEY_FAILURE_WINDOW_MS) {
      entry.count += 1;
      return;
    }
    this.failures.delete(ip);
    this.failures.set(ip, { count: 1, windowStart: now });
    this.prune(now);
  }

  get trackedIps(): number {
    return this.failures.size;
  }

  // Removes finished windows; if still over the ceiling, forgets the oldest ones
  // (the Map keeps insertion order).
  private prune(now: number): void {
    if (this.failures.size <= API_KEY_FAILURE_MAX_TRACKED_IPS) return;
    for (const [ip, entry] of this.failures) {
      if (now - entry.windowStart >= API_KEY_FAILURE_WINDOW_MS) {
        this.failures.delete(ip);
      }
    }
    for (const ip of this.failures.keys()) {
      if (this.failures.size <= API_KEY_FAILURE_MAX_TRACKED_IPS) return;
      this.failures.delete(ip);
    }
  }
}

// Single instance of the process: API key guards are instantiated per module
// (tasks, areas, feedback...) and cannot depend on an AuthModule provider
// without importing it everywhere.
export const apiKeyFailureTracker = new ApiKeyFailureTracker();

interface ApiKeyRequest {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Wraps the canActivate of a guard that accepts an API key. It only counts
 * failures when the request carried x-api-key: in JwtOrApiKeyAuthGuard, a valid
 * JWT cookie passes before the API key strategy and never gets here as a failure.
 */
export async function guardApiKeyFailures(
  context: ExecutionContext,
  activate: () => Promise<boolean>,
  tracker: ApiKeyFailureTracker = apiKeyFailureTracker,
): Promise<boolean> {
  const req = context.switchToHttp().getRequest<ApiKeyRequest>();
  if (!req.headers[API_KEY_HEADER]) return activate();

  const ip = req.ip ?? '';
  if (tracker.isBlocked(ip)) {
    throw new HttpException(
      TOO_MANY_FAILURES_MESSAGE,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  try {
    return await activate();
  } catch (err) {
    if (err instanceof UnauthorizedException) tracker.recordFailure(ip);
    throw err;
  }
}
