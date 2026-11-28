import { Injectable } from '@nestjs/common';
import { SecurityEventType, SessionRevokeReason } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { isTwoFactorEnabled } from '../../config/app.config';

// Ceilings of the "Download my security activity" export (Devices page). A normal
// account has half a dozen sessions (the expired ones and those revoked more than 7
// days ago are deleted by the cron); this only limits a pathological case.
export const SECURITY_EXPORT_MAX_SESSIONS = 200;
export const SECURITY_EXPORT_MAX_EVENTS = 200;

// Which SecurityLog rows count as security activity of the user themselves. The
// ADMIN_* types are left out: there the userId is that of the admin who did the
// moderation, not an event about the account.
export const SECURITY_EXPORT_EVENT_TYPES: readonly SecurityEventType[] = [
  SecurityEventType.REFRESH_TOKEN_REUSE,
  SecurityEventType.RATE_LIMIT_EXCEEDED,
];

export interface SecurityActivitySession {
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: SessionRevokeReason | null;
  userAgent: string | null;
  // Already comes masked from the DB (IPv4 /24, IPv6 /48), the same as the Devices
  // page shows. Never the full IP.
  ipMasked: string | null;
  current: boolean;
}

export interface SecurityActivityEvent {
  type: SecurityEventType;
  firstAt: Date;
  lastAt: Date;
  count: number;
}

export interface SecurityActivityExport {
  generatedAt: Date;
  accountCreatedAt: Date | null;
  // null with 2FA turned off in the backend (TWO_FACTOR_ENABLED) or not active.
  twoFactorEnabledAt: Date | null;
  sessions: SecurityActivitySession[];
  events: SecurityActivityEvent[];
  sessionsTruncated: boolean;
  eventsTruncated: boolean;
}

/**
 * Personal export of what the DB already stores about account security:
 * per-device sessions (including revoked ones still stored), SecurityLog events
 * of the user themselves and the 2FA activation date.
 *
 * Rules: all queries filter by userId; the selects are explicit and never read
 * hashes, tokens, secrets or the full IP of the SecurityLog (the Devices page
 * does not show it, so neither does the export).
 */
@Injectable()
export class SecurityActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async exportForUser(
    userId: string,
    currentSessionId: string | undefined,
    now: Date = new Date(),
  ): Promise<SecurityActivityExport> {
    const [user, sessionRows, eventRows] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { createdAt: true, twoFactorEnabledAt: true },
      }),
      this.prisma.userSession.findMany({
        where: { userId },
        select: {
          id: true,
          createdAt: true,
          lastSeenAt: true,
          expiresAt: true,
          revokedAt: true,
          revokedReason: true,
          userAgent: true,
          ipMasked: true,
        },
        orderBy: { createdAt: 'desc' },
        // +1 only to know whether any was left out.
        take: SECURITY_EXPORT_MAX_SESSIONS + 1,
      }),
      this.prisma.securityLog.findMany({
        where: { userId, type: { in: [...SECURITY_EXPORT_EVENT_TYPES] } },
        select: {
          type: true,
          createdAt: true,
          updatedAt: true,
          count: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: SECURITY_EXPORT_MAX_EVENTS + 1,
      }),
    ]);

    // Fields copied one by one (and not `...row`): even if the select changes, a new
    // column (hash, token) never slips into the export by accident.
    const sessions = sessionRows
      .slice(0, SECURITY_EXPORT_MAX_SESSIONS)
      .map((row) => ({
        createdAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
        expiresAt: row.expiresAt,
        revokedAt: row.revokedAt,
        revokedReason: row.revokedReason,
        userAgent: row.userAgent,
        ipMasked: row.ipMasked,
        current: currentSessionId !== undefined && row.id === currentSessionId,
      }));
    const events = eventRows
      .slice(0, SECURITY_EXPORT_MAX_EVENTS)
      .map((row) => ({
        type: row.type,
        firstAt: row.createdAt,
        lastAt: row.updatedAt,
        count: row.count,
      }));

    return {
      generatedAt: now,
      accountCreatedAt: user?.createdAt ?? null,
      twoFactorEnabledAt: isTwoFactorEnabled()
        ? (user?.twoFactorEnabledAt ?? null)
        : null,
      sessions,
      events,
      sessionsTruncated: sessionRows.length > SECURITY_EXPORT_MAX_SESSIONS,
      eventsTruncated: eventRows.length > SECURITY_EXPORT_MAX_EVENTS,
    };
  }
}
