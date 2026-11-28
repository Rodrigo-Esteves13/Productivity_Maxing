import { Injectable } from '@nestjs/common';
import { Prisma, Role, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

// How long a user's role/version stay in memory. It is the maximum
// time a demotion or a logout done on another instance takes to arrive
// here; on the SAME instance the effect is immediate, because whoever changes it calls
// invalidate() / bumpTokenVersion().
const CACHE_TTL_MS = 30_000;
const MAX_CACHED_USERS = 5_000;

export interface SessionState {
  role: Role;
  tokenVersion: number;
}

interface CachedState extends SessionState {
  expiresAt: number;
}

interface CachedDeviceSession {
  userId: string;
  active: boolean;
  expiresAt: number;
}

/**
 * What JwtStrategy needs to know on each request and that can NOT come from the
 * JWT itself: the current role (so a demotion applies immediately) and the
 * session version (so a logout/password change invalidates old tokens).
 * Lives next to AccountStatusService, for the same reason (avoids the
 * AuthModule <-> UsersModule cycle).
 */
@Injectable()
export class SessionStateService {
  private cache = new Map<string, CachedState>();
  // State of each device session (UserSession) referenced by the
  // `sid` claim of the JWT. Same TTL and same limit as the user cache: revoking
  // a device applies immediately on this instance (invalidateDeviceSession) and within
  // 30s on the others.
  private deviceSessions = new Map<string, CachedDeviceSession>();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Is the device session `sessionId` still valid for `userId`? False if
   * it does not exist, belongs to another user, was revoked or the refresh expired.
   */
  async isDeviceSessionActive(
    sessionId: string,
    userId: string,
    now: number = Date.now(),
  ): Promise<boolean> {
    const hit = this.deviceSessions.get(sessionId);
    if (hit && hit.expiresAt > now) {
      return hit.active && hit.userId === userId;
    }

    const row = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true },
    });
    const active =
      !!row && row.revokedAt === null && row.expiresAt.getTime() > now;

    if (this.deviceSessions.size >= MAX_CACHED_USERS) {
      this.deviceSessions.clear();
    }
    this.deviceSessions.set(sessionId, {
      userId: row?.userId ?? '',
      active,
      expiresAt: now + CACHE_TTL_MS,
    });
    return active && row?.userId === userId;
  }

  /** Forgets the cached state of a session (e.g. it was just revoked). */
  invalidateDeviceSession(sessionId: string): void {
    this.deviceSessions.delete(sessionId);
  }

  /** Same for all sessions of a user (bulk revocation). */
  invalidateDeviceSessionsOfUser(userId: string): void {
    for (const [sessionId, entry] of this.deviceSessions) {
      if (entry.userId === userId) this.deviceSessions.delete(sessionId);
    }
  }

  /** Current user state, or null if the account no longer exists. */
  async get(
    userId: string,
    now: number = Date.now(),
  ): Promise<SessionState | null> {
    const hit = this.cache.get(userId);
    if (hit && hit.expiresAt > now) {
      return { role: hit.role, tokenVersion: hit.tokenVersion };
    }

    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, tokenVersion: true },
    });
    if (!row) {
      this.cache.delete(userId);
      return null;
    }

    // Simple limit: if it fills up (many active users), start over.
    if (this.cache.size >= MAX_CACHED_USERS) this.cache.clear();
    this.cache.set(userId, { ...row, expiresAt: now + CACHE_TTL_MS });
    return row;
  }

  /** Forgets the cached state (e.g. the role changed or the account was deleted). */
  invalidate(userId: string): void {
    this.cache.delete(userId);
  }

  /**
   * Invalidates ALL sessions of the user: bumps the version in the DB and returns the
   * updated user, so the caller can immediately issue a new token
   * (with the new version) for the session that should continue.
   *
   * `client`: inside a transaction (see SessionTokenService.
   * revokeAllSessions), the caller has to invalidate the cache again AFTER
   * the commit: the invalidation here runs before it, and a request in the meantime could
   * cache the old version again.
   */
  async bumpTokenVersion(
    userId: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<User> {
    const updated = await client.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    this.invalidate(userId);
    return updated;
  }
}
