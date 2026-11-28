import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { SubscribePushDto } from './dto/subscribe-push.dto';
import {
  buildPushActionLabel,
  buildPushText,
  isMutablePushKey,
  type PushActionId,
  type PushMessageKey,
} from './push-messages';
import {
  MS_PER_DAY,
  MS_PER_MINUTE,
  MS_PER_SECOND,
} from '../common/time.constants';
import { MEDICATION_REMINDER_WINDOW_MINUTES } from '../wellbeing/wellbeing.constants';
import {
  CircuitBreaker,
  CircuitOpenError,
} from '../common/circuit-breaker.util';
import {
  PUSH_BREAKER_FAILURE_THRESHOLD,
  PUSH_BREAKER_OPEN_MS,
  PUSH_TIMEOUT_MS,
  isProviderFailureStatus,
} from '../common/http-resilience.constants';
import {
  FOCUS_BLOCK_END_MAX_LATE_MINUTES,
  FOCUS_NOTIFICATION_TAG,
} from './push.constants';

const HTTP_NOT_FOUND = 404;
const HTTP_GONE = 410;

// Network/timeout errors that count as a push service failure. Everything else
// without HTTP status (e.g. invalid p256dh/auth keys, validated locally by
// web-push before any request) is a problem of that subscription: if it
// counted, one account with junk subscriptions would open the FCM circuit for everyone.
const PUSH_NETWORK_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPIPE',
]);
const PUSH_NETWORK_ERROR_NAMES: ReadonlySet<string> = new Set([
  'AbortError',
  'TimeoutError',
]);
// web-push message when the socket exceeds PUSH_TIMEOUT_MS.
const PUSH_SOCKET_TIMEOUT_MESSAGE = 'socket timeout';

/**
 * Only counts as a push service failure (breaker shared per service):
 * - WebPushError with 429 or >= 500;
 * - real network/timeout error.
 * 404/410 (dead subscription), other 4xx and local validation errors never.
 */
export function isPushServiceFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { statusCode, code, name, message } = error as {
    statusCode?: unknown;
    code?: unknown;
    name?: unknown;
    message?: unknown;
  };
  if (typeof statusCode === 'number')
    return isProviderFailureStatus(statusCode);
  if (typeof code === 'string' && PUSH_NETWORK_ERROR_CODES.has(code)) {
    return true;
  }
  if (typeof name === 'string' && PUSH_NETWORK_ERROR_NAMES.has(name)) {
    return true;
  }
  return (
    typeof message === 'string' &&
    message.toLowerCase() === PUSH_SOCKET_TIMEOUT_MESSAGE
  );
}

const MAX_SUBSCRIPTIONS_PER_USER = 10;

// Request notifications (access to a note, reading the notes of a friend): at most one
// per pair per day. Without this, cancelling and requesting again notified the owner in
// a loop. In memory (there is only one instance on Render); a restart only
// allows one extra notification. Limited size so it never grows without bound.
export const REQUEST_NOTIFY_COOLDOWN_MS = MS_PER_DAY;
const MAX_COOLDOWN_ENTRIES = 10_000;

// The server POSTs to the `endpoint` the client sends: without this list, a
// malicious user would register http://internal-network/... and use the backend as a proxy
// (SSRF). Only the real browser push services are accepted.
const ALLOWED_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
];

/** Push service (suffix from the list) of an endpoint, or null if none. */
export function pushServiceOf(endpoint: string): string | null {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    return (
      ALLOWED_PUSH_HOST_SUFFIXES.find(
        (suffix) => host === suffix || host.endsWith(`.${suffix}`),
      ) ?? null
    );
  } catch {
    return null;
  }
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  return pushServiceOf(endpoint) !== null;
}

export interface PushNotifyOptions {
  name?: string;
  title?: string;
  /** How many more (grouped notifications, e.g. "and 2 more deadlines"). */
  count?: number;
  /** Path inside the app to open on click (always relative). */
  url: string;
  /**
   * "Took it" button (only on medication reminders, see DOSE_ACTION_KEYS):
   * signed token that only marks one dose (medication-dose-action.token.ts).
   */
  doseAction?: { token: string };
}

// Notifications that can carry the "Took it" button. Any other ignores doseAction.
const DOSE_ACTION_KEYS: ReadonlySet<PushMessageKey> = new Set([
  'medicationDue',
  'medicationsDue',
  'medicationFollowUp',
]);
export const DOSE_ACTION_ID: PushActionId = 'taken';

/** Extra payload fields for the "Took it" button (empty if not applicable). */
export function doseActionPayload(
  lang: string,
  key: PushMessageKey,
  options: PushNotifyOptions,
): {
  actions?: { action: PushActionId; title: string }[];
  actionToken?: string;
} {
  const token = options.doseAction?.token;
  if (!token || !DOSE_ACTION_KEYS.has(key)) return {};
  return {
    actions: [
      {
        action: DOSE_ACTION_ID,
        title: buildPushActionLabel(lang, DOSE_ACTION_ID),
      },
    ],
    actionToken: token,
  };
}

// How long the push service keeps a notification for an offline phone.
// By default one day; an hours old medication reminder could lead to
// a dose taken at the wrong time, so it expires with the reminder window.
export const DEFAULT_PUSH_TTL_SECONDS = MS_PER_DAY / MS_PER_SECOND;
const MEDICATION_PUSH_TTL_SECONDS =
  (MEDICATION_REMINDER_WINDOW_MINUTES * MS_PER_MINUTE) / MS_PER_SECOND;
const FOCUS_BLOCK_END_PUSH_TTL_SECONDS =
  (FOCUS_BLOCK_END_MAX_LATE_MINUTES * MS_PER_MINUTE) / MS_PER_SECOND;
const PUSH_TTL_SECONDS: Partial<Record<PushMessageKey, number>> = {
  medicationDue: MEDICATION_PUSH_TTL_SECONDS,
  medicationsDue: MEDICATION_PUSH_TTL_SECONDS,
  medicationFollowUp: MEDICATION_PUSH_TTL_SECONDS,
  focusBlockEnded: FOCUS_BLOCK_END_PUSH_TTL_SECONDS,
};

export function pushTtlSeconds(key: PushMessageKey): number {
  return PUSH_TTL_SECONDS[key] ?? DEFAULT_PUSH_TTL_SECONDS;
}

// Notification tag (a new one with the same tag replaces the old one in the
// tray). By default the message key; the Focus alert shares its tag with the
// in-page alert so a tab that is open never shows it twice.
const PUSH_TAGS: Partial<Record<PushMessageKey, string>> = {
  focusBlockEnded: FOCUS_NOTIFICATION_TAG,
};

export function pushTagFor(key: PushMessageKey): string {
  return PUSH_TAGS[key] ?? key;
}

// Relative app path: starts with a single slash.
const APP_PATH_PATTERN = /^\/(?!\/)/;

@Injectable()
export class PushService implements OnModuleInit {
  private readonly logger = new Logger(PushService.name);
  private enabled = false;
  private readonly lastNotifiedAt = new Map<string, number>();
  // One circuit per push service (FCM being down does not block Mozilla). At
  // most one per allowed suffix, so the map never grows.
  private readonly breakers = new Map<string, CircuitBreaker>();

  constructor(private readonly prisma: PrismaService) {}

  private breakerFor(endpoint: string): CircuitBreaker {
    const service = pushServiceOf(endpoint) ?? 'unknown';
    let breaker = this.breakers.get(service);
    if (!breaker) {
      breaker = new CircuitBreaker({
        name: `Web push ${service}`,
        failureThreshold: PUSH_BREAKER_FAILURE_THRESHOLD,
        openDurationMs: PUSH_BREAKER_OPEN_MS,
        isFailure: isPushServiceFailure,
      });
      this.breakers.set(service, breaker);
    }
    return breaker;
  }

  onModuleInit() {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT; // ex: mailto:tu@dominio.pt
    if (!publicKey || !privateKey || !subject) {
      this.logger.warn(
        'VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY/VAPID_SUBJECT missing, push disabled.',
      );
      return;
    }
    webpush.setVapidDetails(subject, publicKey, privateKey);
    this.enabled = true;
  }

  getPublicKey(): { publicKey: string | null } {
    return { publicKey: this.enabled ? process.env.VAPID_PUBLIC_KEY! : null };
  }

  /**
   * To warn on screen (e.g. medication reminders enabled with no
   * device with push, which otherwise would never arrive). Only counts the
   * devices of the user.
   */
  async getStatus(userId: string): Promise<PushStatus> {
    if (!this.enabled) return { configured: false, devices: 0 };
    const devices = await this.prisma.pushSubscription.count({
      where: { userId },
    });
    return { configured: true, devices };
  }

  async subscribe(userId: string, dto: SubscribePushDto) {
    if (!isAllowedPushEndpoint(dto.endpoint)) {
      throw new BadRequestException('Unsupported push service.');
    }
    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint: dto.endpoint },
    });
    // The same browser can switch accounts: the subscription moves to the current user.
    if (!existing) {
      const count = await this.prisma.pushSubscription.count({
        where: { userId },
      });
      if (count >= MAX_SUBSCRIPTIONS_PER_USER) {
        throw new BadRequestException('Too many devices subscribed.');
      }
    }
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint },
      create: {
        userId,
        endpoint: dto.endpoint,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        lang: dto.lang ?? 'en',
      },
      update: {
        userId,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        lang: dto.lang ?? 'en',
      },
    });
    return { subscribed: true };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return { subscribed: false };
  }

  /**
   * Sends a notification to ALL devices of the user. Never throws: a failed
   * notification must not break the request that originated it (approve, request access...).
   * Returns on how many devices the send was accepted (0 with push disabled).
   */
  async notifyUser(
    userId: string,
    key: PushMessageKey,
    options: PushNotifyOptions,
  ): Promise<number> {
    if (!this.enabled) return 0;
    try {
      return (await this.deliverToUser(userId, key, options)).delivered;
    } catch (error) {
      this.logger.warn(`notifyUser failed: ${(error as Error).message}`);
      return 0;
    }
  }

  /**
   * Like notifyUser, but at most once per `dedupeKey` within
   * `cooldownMs` (e.g. the same request cancelled and redone). Returns 0 when
   * suppressed.
   */
  async notifyUserOnce(
    userId: string,
    key: PushMessageKey,
    options: PushNotifyOptions,
    dedupeKey: string,
    cooldownMs = REQUEST_NOTIFY_COOLDOWN_MS,
    now = Date.now(),
  ): Promise<number> {
    const last = this.lastNotifiedAt.get(dedupeKey);
    if (last !== undefined && now - last < cooldownMs) return 0;
    this.rememberNotified(dedupeKey, now, cooldownMs);
    return this.notifyUser(userId, key, options);
  }

  private rememberNotified(dedupeKey: string, now: number, cooldownMs: number) {
    if (this.lastNotifiedAt.size >= MAX_COOLDOWN_ENTRIES) {
      for (const [k, at] of this.lastNotifiedAt) {
        if (now - at >= cooldownMs) this.lastNotifiedAt.delete(k);
      }
      // Still full: discards the oldest (Map keeps insertion order).
      if (this.lastNotifiedAt.size >= MAX_COOLDOWN_ENTRIES) {
        const oldest = this.lastNotifiedAt.keys().next();
        if (!oldest.done) this.lastNotifiedAt.delete(oldest.value);
      }
    }
    this.lastNotifiedAt.delete(dedupeKey);
    this.lastNotifiedAt.set(dedupeKey, now);
  }

  /**
   * Test notification to diagnose "I received nothing": says how many
   * devices the user has registered and on how many the send was accepted.
   */
  async sendTest(userId: string): Promise<PushTestResult> {
    if (!this.enabled) return { configured: false, devices: 0, delivered: 0 };
    const { devices, delivered } = await this.deliverToUser(
      userId,
      'pushTest',
      {
        url: '/profile',
      },
    );
    return { configured: true, devices, delivered };
  }

  private async deliverToUser(
    userId: string,
    key: PushMessageKey,
    options: PushNotifyOptions,
  ): Promise<{ devices: number; delivered: number }> {
    // A single query: devices and the notification types the user muted.
    const subs = await this.prisma.pushSubscription.findMany({
      where: { userId },
      include: { user: { select: { mutedPushKinds: true } } },
    });
    // Type turned off by the user: nothing to send. Counts as delivered so that
    // periodic notifications do not unset the marker and retry.
    if (
      subs.length > 0 &&
      isMutablePushKey(key) &&
      subs[0].user.mutedPushKinds.includes(key)
    ) {
      return { devices: subs.length, delivered: subs.length };
    }
    if (subs.length === 0) {
      this.logger.log(`Push "${key}": the user has no registered devices.`);
    }
    const results = await Promise.all(
      subs.map(async (sub) => {
        const text = buildPushText(sub.lang, key, options);
        const payload = JSON.stringify({
          title: text.title,
          body: text.body,
          // Only app paths ('/x'); '//host' would be an external URL.
          url: APP_PATH_PATTERN.test(options.url) ? options.url : '/',
          tag: pushTagFor(key),
          // Send time: the SW shows it instead of the arrival time.
          sentAt: Date.now(),
          ...doseActionPayload(sub.lang, key, options),
        });
        try {
          await this.breakerFor(sub.endpoint).execute(() =>
            webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload,
              {
                TTL: pushTtlSeconds(key),
                urgency: 'high',
                timeout: PUSH_TIMEOUT_MS,
              },
            ),
          );
          return true;
        } catch (error) {
          // Circuit open: neither sends nor deletes; the change was already logged.
          if (error instanceof CircuitOpenError) return false;
          const status = (error as { statusCode?: number }).statusCode;
          // 404/410 = dead subscription (browser uninstalled/permission revoked).
          if (status === HTTP_NOT_FOUND || status === HTTP_GONE) {
            await this.prisma.pushSubscription
              .deleteMany({ where: { id: sub.id } })
              .catch(() => undefined);
          } else {
            this.logger.warn(`Push failed (${status ?? 'no status'}).`);
          }
          return false;
        }
      }),
    );
    return { devices: subs.length, delivered: results.filter(Boolean).length };
  }
}

export interface PushStatus {
  configured: boolean;
  devices: number;
}

export interface PushTestResult {
  configured: boolean;
  devices: number;
  delivered: number;
}
