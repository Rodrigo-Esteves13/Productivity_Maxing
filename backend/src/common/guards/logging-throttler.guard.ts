import { Injectable, ExecutionContext, OnModuleDestroy } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  ThrottlerGuard,
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
  type ThrottlerLimitDetail,
  type ThrottlerRequest,
} from '@nestjs/throttler';
import { SecurityLogsService } from '../../security-logs/security-logs.service';
import type { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { redactSecretPath } from '../redact-secret-path.util';
import {
  IP_CEILING_KEY_SUFFIX,
  NON_IP_TRACKER_PREFIX,
  THROTTLE_IP_CEILING_KEY,
} from '../throttle.util';

interface PendingBucket {
  count: number;
  ip: string;
  method: string;
  path: string;
  userAgent?: string;
  userId?: string | null;
}

// A burst (e.g. a stress test, or a real attack) can generate
// hundreds of 429s per second. Writing 1 SecurityLog per blocked request
// already exhausted the DB connection pool (it happened in the local test
// of 1000 requests, see conversation). Instead, we aggregate in memory by
// IP+path and only flush to the DB at most once every 5s per key,
// with the real `count` of how many were blocked in that interval.
const FLUSH_INTERVAL_MS = 5000;

/**
 * Replaces the base ThrottlerGuard as APP_GUARD (see app.module.ts). All the
 * rest of the behavior (100 req/min global, per route @Throttle on
 * login/register) stays the same. The only difference is this extra hook:
 * whenever a request is actually blocked (429), it aggregates the block in
 * memory and, at most every 5s per IP+path, writes a SecurityLog (with the
 * accumulated count) so the admin page (/admin/security-logs) shows who is
 * hammering the API.
 *
 * The first 3 constructor parameters have to replicate exactly the
 * decorators of the original ThrottlerGuard (@InjectThrottlerOptions /
 * @InjectThrottlerStorage). Without them Nest cannot resolve these tokens
 * and startup fails with "Nest can't resolve dependencies".
 */
@Injectable()
export class LoggingThrottlerGuard
  extends ThrottlerGuard
  implements OnModuleDestroy
{
  // key = `${ip}:${path}`: aggregates by who+where, not per individual request.
  // In memory on purpose: lost on process restart, which is
  // acceptable (this is operational telemetry, not the definitive record;
  // what matters is not exhausting the DB in a burst, not surviving a
  // restart in the middle of an attack).
  private readonly pending = new Map<string, PendingBucket>();
  private readonly lastFlush = new Map<string, number>();
  // Delayed flush timer (E-07): before, the 429s arriving within the 5s
  // after a flush stayed in `pending` until there was ANOTHER 429 for the
  // same key; if the burst stopped there, they never reached the DB (and the Map
  // grew forever). Now, while there is anything pending, a timer
  // writes everything after FLUSH_INTERVAL_MS. Stopped when there is nothing.
  private flushTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly securityLogsService: SecurityLogsService,
  ) {
    super(options, storageService, reflector);
  }

  /**
   * Routes with @ThrottleIpCeiling (normal limit counted by another key, e.g.
   * the session in POST /auth/refresh) first go through a per IP ceiling,
   * with the same window and its own key (suffix), and only then through the
   * route limit. The other routes stay exactly as in the base ThrottlerGuard.
   */
  protected async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const { context, generateKey } = requestProps;
    const ceiling = this.reflector.getAllAndOverride<number | undefined>(
      THROTTLE_IP_CEILING_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (ceiling !== undefined) {
      await super.handleRequest({
        ...requestProps,
        limit: ceiling,
        getTracker: (req) => this.getTracker(req),
        generateKey: (ctx, tracker, name) =>
          generateKey(ctx, tracker, `${name}${IP_CEILING_KEY_SUFFIX}`),
      });
    }
    return super.handleRequest(requestProps);
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const req = context.switchToHttp().getRequest<Request>();
    const ip = this.extractIp(req, throttlerLimitDetail.tracker);
    // No secret tokens (e.g. .ics feed link) in the SecurityLogs.
    const path = redactSecretPath(req.originalUrl);
    const key = `${ip}:${path}`;
    const user = req.user as AuthenticatedUser | undefined;

    const existing = this.pending.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      this.pending.set(key, {
        count: 1,
        ip,
        method: req.method,
        path,
        userAgent: req.headers['user-agent'],
        userId: user?.id ?? null,
      });
    }

    const now = Date.now();
    const lastFlushedAt = this.lastFlush.get(key) ?? 0;

    if (now - lastFlushedAt >= FLUSH_INTERVAL_MS) {
      const bucket = this.pending.get(key);
      this.pending.delete(key);
      this.lastFlush.set(key, now);

      if (bucket) {
        // Fire-and-forget on purpose: writing the log must not delay or
        // (even worse) replace the 429 with a 500 if the DB is down.
        void this.securityLogsService.recordEvent(bucket);
      }
    }
    if (this.pending.size > 0) this.scheduleFlush();

    await super.throwThrottlingException(context, throttlerLimitDetail);
  }

  onModuleDestroy(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.flushAll();
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      this.flushAll();
    }, FLUSH_INTERVAL_MS);
    // Does not keep the process alive just because of this (shutdown, tests).
    this.flushTimer.unref?.();
  }

  // Writes all pending buckets and forgets keys without recent
  // activity, so the two Maps do not grow without limit.
  private flushAll(): void {
    const now = Date.now();
    for (const [key, bucket] of this.pending) {
      this.lastFlush.set(key, now);
      void this.securityLogsService.recordEvent(bucket);
    }
    this.pending.clear();
    for (const [key, at] of this.lastFlush) {
      if (now - at >= FLUSH_INTERVAL_MS) this.lastFlush.delete(key);
    }
  }

  // The throttler "tracker" is already the identifier it used itself
  // to count requests (req.ip by default, see getTracker() in the
  // base ThrottlerGuard), so it is the most faithful source of the real "who".
  // req.ip is only correct with app.set('trust proxy', ...) active (see
  // main.ts); without it, behind the Render proxy, it would always be the
  // internal proxy IP, not the client one. A tracker that is not an IP (e.g. the
  // session in POST /auth/refresh) never goes to the SecurityLog: the IP is used.
  private extractIp(req: Request, tracker: string): string {
    const trackerIp = tracker.startsWith(NON_IP_TRACKER_PREFIX)
      ? undefined
      : tracker;
    return trackerIp || req.ip || 'unknown';
  }
}
