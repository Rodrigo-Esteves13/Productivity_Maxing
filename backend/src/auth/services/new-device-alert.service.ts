import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../mail/mail.service';
import { PushService } from '../../push/push.service';
import { resolveMailLanguage } from '../../mail/mail-messages';
import { DEVICES_PATH } from '../../common/app-links.util';
import { getFrontendUrl } from '../../config/app.config';
import {
  describeClient,
  UNKNOWN_CLIENT_LABEL,
} from '../client-description.util';
import { maskIp, truncateUserAgent } from '../session-client.util';
import type { SessionClientInfo } from './user-sessions.service';

// How many previous sessions are compared. A normal account has half a dozen (the
// expired/revoked ones are deleted by the cron); the ceiling only avoids reading
// without end.
const MAX_PREVIOUS_SESSIONS = 500;
const PAIR_SEPARATOR = '|';

export interface NewDeviceSession {
  userId: string;
  sessionId: string;
  client: SessionClientInfo;
  at: Date;
}

function pairKey(
  userAgent: string | null | undefined,
  ipMasked: string | null | undefined,
): string {
  const { browser, os } = describeClient(userAgent);
  return [browser, os, ipMasked ?? ''].join(PAIR_SEPARATOR);
}

/**
 * "New device" alert: when a session is born (real login, never a refresh) and
 * the pair (browser + system, masked IP) never appeared in the previous sessions
 * of the account (including revoked and expired ones still stored), it warns by
 * email and push. The first session of an account never warns. Never throws: the
 * caller runs this in the background.
 */
@Injectable()
export class NewDeviceAlertService {
  private readonly logger = new Logger(NewDeviceAlertService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly push: PushService,
  ) {}

  /** true if the warning was fired. */
  async checkAndNotify(session: NewDeviceSession): Promise<boolean> {
    const userAgent = truncateUserAgent(session.client.userAgent);
    const ipMasked = maskIp(session.client.ip);
    const { browser, os } = describeClient(userAgent);
    // With nothing recognizable there is nothing to show in the warning.
    if (
      browser === UNKNOWN_CLIENT_LABEL &&
      os === UNKNOWN_CLIENT_LABEL &&
      !ipMasked
    ) {
      return false;
    }

    const previous = await this.prisma.userSession.findMany({
      where: { userId: session.userId, id: { not: session.sessionId } },
      select: { userAgent: true, ipMasked: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_PREVIOUS_SESSIONS,
    });
    if (previous.length === 0) return false;

    const current = pairKey(userAgent, ipMasked);
    if (
      previous.some((row) => pairKey(row.userAgent, row.ipMasked) === current)
    ) {
      return false;
    }

    await this.notify(session, { browser, os, ipMasked });
    return true;
  }

  private async notify(
    session: NewDeviceSession,
    device: { browser: string; os: string; ipMasked: string | null },
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        email: true,
        // Language of the app (that of the push subscriptions), as in the other emails.
        pushSubscriptions: {
          select: { lang: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });
    if (!user) return;
    const lang = resolveMailLanguage(user.pushSubscriptions[0]?.lang);
    const devicesLink = `${getFrontendUrl()}${DEVICES_PATH}`;
    const label = [
      `${device.browser} / ${device.os}`,
      ...(device.ipMasked ? [device.ipMasked] : []),
    ].join(', ');

    // allSettled: one channel failing never blocks the other.
    const results = await Promise.allSettled([
      this.mail.sendNewDeviceLoginEmail(
        user.email,
        { ...device, at: session.at },
        devicesLink,
        lang,
      ),
      this.push.notifyUser(session.userId, 'newDeviceLogin', {
        title: label,
        url: DEVICES_PATH,
      }),
    ]);
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        this.logger.error(
          `New device alert ${index === 0 ? 'email' : 'push'} failed: ${
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason)
          }`,
        );
      }
    });
  }
}
