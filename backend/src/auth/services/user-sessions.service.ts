import {
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  Prisma,
  SecurityEventType,
  SessionRevokeReason,
  User,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SessionStateService } from '../../account-status/session-state.service';
import { SecurityLogsService } from '../../security-logs/security-logs.service';
import { RefreshTokenCodec } from '../refresh-token.codec';
import { maskIp, truncateUserAgent } from '../session-client.util';
import { runInBackground } from '../../common/background.util';
import { safeEqual } from '../../common/safe-equal.util';
import { NewDeviceAlertService } from './new-device-alert.service';
import {
  GRACE_WINDOW_MS,
  MAX_GRACE_ENTRIES,
  REFRESH_TOKEN_TTL_MS,
  REVOKED_SESSION_RETENTION_MS,
} from '../session.constants';

// Data of the request that created/renewed the session. ip and userAgent are stored
// already reduced (see session-client.util.ts); method/path only serve the
// SecurityLog of a reuse.
export interface SessionClientInfo {
  ip?: string;
  userAgent?: string;
  method?: string;
  path?: string;
}

export interface IssuedSession {
  sessionId: string;
  refreshToken: string;
  expiresAt: Date;
}

export interface RotatedSession extends IssuedSession {
  user: User;
}

export interface DeviceSessionView {
  id: string;
  userAgent: string | null;
  ipMasked: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  current: boolean;
}

// Result of the refresh transaction. Rejections leave the transaction as a value
// (and not as an exception) so that the revocation done inside is persisted: an
// exception inside $transaction would undo it.
// viaGrace: the rotation came from the previous token, inside the grace window
// (lost response). The replaced hash was already kept in memory inside the
// transaction (see rememberRotation).
type RotationOutcome =
  | {
      kind: 'rotated';
      session: RotatedSession;
      viaGrace: boolean;
    }
  | { kind: 'invalid' }
  | { kind: 'conflict' }
  | { kind: 'reuse'; userId: string };

// Ceiling of rows returned in the device list (a normal account has half a dozen;
// this only avoids a huge response in a pathological case).
const MAX_LISTED_SESSIONS = 100;
const DEFAULT_REFRESH_METHOD = 'POST';
const DEFAULT_REFRESH_PATH = '/auth/refresh';
const INVALID_REFRESH_MESSAGE = 'Session expired. Please log in again.';

// Last rotation of a session, for lost response tolerance.
// graceSpent: this entry was already born from a grace rotation and does not
// authorize another one (no chaining: see the class comment).
// userId: only so that revokeAllExcept can delete the user's entries without going
// to the DB for the revoked ids.
interface RotationMemory {
  previousHash: string;
  rotatedAt: number;
  graceSpent: boolean;
  userId: string;
}

// Undoes what a rotation wrote to memory, if the transaction fails after the
// compare-and-swap (rollback or failed commit).
interface PendingRotationMemory {
  undo?: () => void;
}

/**
 * Per-device sessions with a refresh token rotated on every use.
 *
 * Refresh (rotate) rules:
 * - The token ALWAYS rotates: the old one stops being valid at the same instant.
 * - Atomic swap (compare-and-swap): the UPDATE only happens if the hash is
 *   still the one that was presented, so two simultaneous refreshes with the
 *   same token never both succeed (the second one affects 0 rows).
 * - Reuse: a token with a valid mac for this session that is no longer current
 *   was rotated before. That only happens if someone has a copy (cookie
 *   theft): the whole session is revoked and a SecurityLog is recorded.
 * - Only tolerance: the loser of an exactly simultaneous race (both requests
 *   inside the same transaction) gets a 401 without revoking the session.
 *   The window is the duration of one UPDATE (milliseconds) and an attacker
 *   cannot widen it; without this, two requests from the same browser
 *   colliding would end the legitimate session. Any later use of the old
 *   token already counts as reuse.
 * - Lost response (tolerance): if the response of a refresh is lost after the
 *   commit (tab closed, network dropped), the browser keeps the OLD cookie
 *   and the next refresh would look like reuse. So the immediately previous
 *   hash and the rotation time are kept in memory, per session. That previous
 *   token, presented up to GRACE_WINDOW_MS later, rotates ONCE
 *   (compare-and-swap against the CURRENT DB hash), logging a warning instead
 *   of revoking. Only if the session is still valid (not revoked, not expired,
 *   correct tokenVersion). Everything else stays strict: outside the window, a
 *   hash that is not the immediately previous one (two rotations back or
 *   more), or after a restart (empty memory) counts as reuse.
 * - No chaining: the entry created by a tolerance rotation does not authorize
 *   another one. Without this, a thief with the previous token and the
 *   legitimate browser could rotate alternately forever without anyone being
 *   caught; this way, the next refresh of the legitimate browser (left with
 *   the token the thief invalidated) is treated as reuse and kills everything.
 * - Limitations (accepted, same as the SessionStateService /
 *   TaskMetaCacheService caches): memory of this instance only (the deploy is
 *   a single instance), lost on restart (becomes strict again, never more
 *   permissive) and limited to MAX_GRACE_ENTRIES sessions (the oldest is
 *   dropped). Whoever stole the immediately previous token and uses it within
 *   the window can rotate once; it is logged and the reuse is detected on the
 *   next refresh of the legitimate device.
 * - tokenVersion: if the User one went up (password change, "sign out
 *   everywhere"), the refresh rejects and revokes. The global switch keeps
 *   cutting everything off.
 */
@Injectable()
export class UserSessionsService {
  private readonly logger = new Logger(UserSessionsService.name);
  private readonly codec: RefreshTokenCodec;
  // sessionId -> last rotation (see "Lost response" above). Insertion
  // order = rotation order, so the first key is the oldest.
  private readonly lastRotations = new Map<string, RotationMemory>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessionState: SessionStateService,
    private readonly securityLogs: SecurityLogsService,
    // Optional: without it (tests) session creation notifies nobody.
    @Optional() private readonly deviceAlerts?: NewDeviceAlertService,
  ) {
    // No fallback: boot validation (main.ts) already requires JWT_SECRET, and
    // RefreshTokenCodec throws if it is empty.
    this.codec = new RefreshTokenCodec(process.env.JWT_SECRET ?? '');
  }

  /** New session (login through any method). */
  async create(
    user: Pick<User, 'id' | 'tokenVersion'>,
    client: SessionClientInfo,
    now: Date = new Date(),
  ): Promise<IssuedSession> {
    const issued = await this.insert(user, client, now);
    this.alertIfNewDevice(user.id, issued.sessionId, client, now);
    return issued;
  }

  /**
   * Session for a browser that was ALREADY logged in (old JWT, from before
   * per-device sessions, without `sid`). It is not a new sign-in, so it never
   * triggers the new device alert: without this, every user with two or more
   * devices would get a false "new sign-in" per device in the week after the
   * deploy.
   */
  adoptLegacy(
    user: Pick<User, 'id' | 'tokenVersion'>,
    client: SessionClientInfo,
    now: Date = new Date(),
  ): Promise<IssuedSession> {
    return this.insert(user, client, now);
  }

  private async insert(
    user: Pick<User, 'id' | 'tokenVersion'>,
    client: SessionClientInfo,
    now: Date,
  ): Promise<IssuedSession> {
    const sessionId = randomUUID();
    const { token, hash } = this.codec.mint(sessionId);
    const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
    await this.prisma.userSession.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hash,
        tokenVersion: user.tokenVersion,
        userAgent: truncateUserAgent(client.userAgent),
        ipMasked: maskIp(client.ip),
        createdAt: now,
        lastSeenAt: now,
        expiresAt,
      },
    });
    return { sessionId, refreshToken: token, expiresAt };
  }

  // Only real creation of a session (login) gets here; rotate() never notifies.
  // Background: a slow or failing SMTP or push never delays or breaks the login.
  private alertIfNewDevice(
    userId: string,
    sessionId: string,
    client: SessionClientInfo,
    at: Date,
  ): void {
    const alerts = this.deviceAlerts;
    if (!alerts) return;
    runInBackground(
      Promise.resolve().then(() =>
        alerts.checkAndNotify({ userId, sessionId, client, at }),
      ),
      this.logger,
      'New device alert',
    );
  }

  /** Swaps the refresh token for a new one. Throws 401 on any rejection. */
  async rotate(
    rawToken: string | undefined,
    client: SessionClientInfo,
    now: Date = new Date(),
  ): Promise<RotatedSession> {
    const sessionId = this.codec.parse(rawToken);
    if (!sessionId || !rawToken) {
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }
    const presentedHash = RefreshTokenCodec.hash(rawToken);

    const pending: PendingRotationMemory = {};
    let outcome: RotationOutcome;
    try {
      outcome = await this.prisma.$transaction((tx) =>
        this.rotateInTransaction(
          tx,
          sessionId,
          presentedHash,
          client,
          now,
          pending,
        ),
      );
    } catch (error) {
      // The DB went back to the previous hash: memory goes back too, so that no
      // entry from a rotation that did not happen is left deciding the tolerance.
      pending.undo?.();
      throw error;
    }

    if (outcome.kind === 'rotated') {
      this.logGraceRotation(outcome);
      return outcome.session;
    }

    if (outcome.kind === 'reuse') {
      // The session is dead: the memory of the last rotation is no longer useful.
      // (On a 'conflict' it is not deleted: the entry belongs to the race winner.)
      this.lastRotations.delete(sessionId);
      this.sessionState.invalidateDeviceSession(sessionId);
      this.logger.warn(
        `Refresh token reuse detected: session ${sessionId} revoked (user ${outcome.userId}).`,
      );
      await this.securityLogs.recordEvent({
        type: SecurityEventType.REFRESH_TOKEN_REUSE,
        ip: client.ip ?? '',
        method: client.method ?? DEFAULT_REFRESH_METHOD,
        path: client.path ?? DEFAULT_REFRESH_PATH,
        userAgent: truncateUserAgent(client.userAgent),
        userId: outcome.userId,
      });
    } else {
      // invalid (includes an old tokenVersion, already revoked inside) or
      // conflict: nothing to record beyond the 401. On invalid the session no longer
      // renews, so the memory is removed; on conflict it stays (it is the winner's).
      if (outcome.kind === 'invalid') this.lastRotations.delete(sessionId);
      this.sessionState.invalidateDeviceSession(sessionId);
    }
    throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
  }

  private async rotateInTransaction(
    tx: Prisma.TransactionClient,
    sessionId: string,
    presentedHash: string,
    client: SessionClientInfo,
    now: Date,
    pending: PendingRotationMemory,
  ): Promise<RotationOutcome> {
    const session = await tx.userSession.findUnique({
      where: { id: sessionId },
      include: { user: true },
    });
    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now.getTime()
    ) {
      return { kind: 'invalid' };
    }

    // Token with a valid mac that is no longer current: reuse, unless it is
    // the retry of a lost response (tolerance, see the class).
    const viaGrace = !safeEqual(session.refreshTokenHash, presentedHash);
    if (viaGrace && !this.isGraceRetry(sessionId, presentedHash, now)) {
      await tx.userSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: SessionRevokeReason.TOKEN_REUSE,
        },
      });
      return { kind: 'reuse', userId: session.userId };
    }

    if (session.tokenVersion !== session.user.tokenVersion) {
      await tx.userSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: SessionRevokeReason.GLOBAL_SIGNOUT,
        },
      });
      return { kind: 'invalid' };
    }

    const next = this.codec.mint(sessionId);
    const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
    // Compare-and-swap: only changes if the hash is still the one that was read.
    // On a normal refresh that is the presented one; under tolerance it is the
    // CURRENT DB one (never the presented one, which is no longer there), so two
    // simultaneous attempts still have a single winner.
    const { count } = await tx.userSession.updateMany({
      where: {
        id: sessionId,
        refreshTokenHash: session.refreshTokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        refreshTokenHash: next.hash,
        lastSeenAt: now,
        expiresAt,
        userAgent: truncateUserAgent(client.userAgent) ?? session.userAgent,
        ipMasked: maskIp(client.ip) ?? session.ipMasked,
      },
    });
    if (count !== 1) return { kind: 'conflict' };

    // Already inside the transaction, right after the compare-and-swap: a request
    // with the same token that reads the row after the commit always finds the
    // memory of this rotation (before, between the commit and this write, it looked
    // like reuse and revoked the session). If the transaction fails, rotate()
    // calls the undo.
    pending.undo = this.rememberRotation(
      sessionId,
      session.userId,
      session.refreshTokenHash,
      viaGrace,
      now,
    );

    return {
      kind: 'rotated',
      session: {
        user: session.user,
        sessionId,
        refreshToken: next.token,
        expiresAt,
      },
      viaGrace,
    };
  }

  /**
   * Is the presented token (valid mac, but no longer current) the immediately
   * previous one of this session, within the window, and did that rotation
   * not itself come from the tolerance? Only reads memory; the session
   * validity (revoked, expired, tokenVersion) is checked by the caller.
   */
  private isGraceRetry(
    sessionId: string,
    presentedHash: string,
    now: Date,
  ): boolean {
    const memory = this.lastRotations.get(sessionId);
    if (!memory) return false;
    const elapsed = now.getTime() - memory.rotatedAt;
    return (
      !memory.graceSpent &&
      elapsed >= 0 &&
      elapsed <= GRACE_WINDOW_MS &&
      safeEqual(memory.previousHash, presentedHash)
    );
  }

  /**
   * Stores the just replaced hash as the "previous" one of this session,
   * inside the transaction, right after the compare-and-swap. A tolerance
   * rotation is marked (graceSpent). Returns the undo for a rollback: it
   * restores the entry that existed before (the DB also returns to that
   * state), but only if the current entry is still the one from this rotation
   * (a revoke or another rotation in the meantime wins). Entries evicted by
   * the cap do not come back: that only makes the tolerance stricter, never
   * more permissive.
   */
  private rememberRotation(
    sessionId: string,
    userId: string,
    replacedHash: string,
    viaGrace: boolean,
    now: Date,
  ): () => void {
    const previous = this.lastRotations.get(sessionId);
    // Deleting before inserting keeps Map order = rotation order.
    this.lastRotations.delete(sessionId);
    while (this.lastRotations.size >= MAX_GRACE_ENTRIES) {
      const oldest = this.lastRotations.keys().next();
      if (oldest.done) break;
      this.lastRotations.delete(oldest.value);
    }
    const entry: RotationMemory = {
      previousHash: replacedHash,
      rotatedAt: now.getTime(),
      graceSpent: viaGrace,
      userId,
    };
    this.lastRotations.set(sessionId, entry);
    return () => {
      if (this.lastRotations.get(sessionId) !== entry) return;
      this.lastRotations.delete(sessionId);
      if (previous) this.lastRotations.set(sessionId, previous);
    };
  }

  /**
   * A tolerance rotation leaves a warning, only after the commit: it is not an
   * alarm (the normal case is a lost response), but it stays observable. No
   * SecurityLog: the enum has no low severity type for this and
   * RATE_LIMIT_EXCEEDED would pollute the statistics.
   */
  private logGraceRotation(
    outcome: Extract<RotationOutcome, { kind: 'rotated' }>,
  ): void {
    if (!outcome.viaGrace) return;
    this.logger.warn(
      `Refresh retried with the previous token inside the grace window: session ${outcome.session.sessionId} rotated once (user ${outcome.session.user.id}).`,
    );
  }

  /** Deletes the rotation memory of the revoked sessions of this user. */
  private forgetRotationsOfUser(userId: string, keepSessionId?: string): void {
    for (const [sessionId, memory] of this.lastRotations) {
      if (memory.userId === userId && sessionId !== keepSessionId) {
        this.lastRotations.delete(sessionId);
      }
    }
  }

  /**
   * Revokes ONE session of the user. userId goes in the where: the id of
   * someone else's session affects 0 rows, exactly like an id that does not
   * exist (the caller returns 404 in both cases).
   */
  async revoke(
    userId: string,
    sessionId: string,
    reason: SessionRevokeReason,
    now: Date = new Date(),
  ): Promise<boolean> {
    const { count } = await this.prisma.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
    // Only if the session really belonged to this user: the id of another
    // user's session never deletes another person's tolerance memory.
    if (count > 0) this.lastRotations.delete(sessionId);
    this.sessionState.invalidateDeviceSession(sessionId);
    return count > 0;
  }

  /**
   * Revokes all sessions of the user, except (optionally) one.
   * `client`: see SessionStateService.bumpTokenVersion (inside a transaction,
   * the caller invalidates the cache again after the commit).
   */
  async revokeAllExcept(
    userId: string,
    reason: SessionRevokeReason,
    keepSessionId?: string,
    now: Date = new Date(),
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const { count } = await client.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
      },
      data: { revokedAt: now, revokedReason: reason },
    });
    // Even inside a transaction that later fails, deleting only makes the
    // tolerance stricter (never more permissive).
    this.forgetRotationsOfUser(userId, keepSessionId);
    this.sessionState.invalidateDeviceSessionsOfUser(userId);
    return count;
  }

  /**
   * After raising tokenVersion (password change on this device), the session
   * that continues gets the new version. Otherwise the next refresh would
   * reject it as "older than the global switch".
   */
  async confirmTokenVersion(
    userId: string,
    sessionId: string,
    tokenVersion: number,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await client.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { tokenVersion },
    });
  }

  /** Is the session still valid for this user? (30s cache) */
  isActive(sessionId: string, userId: string): Promise<boolean> {
    return this.sessionState.isDeviceSessionActive(sessionId, userId);
  }

  /** Active sessions of the user, with the current request one marked current. */
  async list(
    userId: string,
    currentSessionId: string | undefined,
    now: Date = new Date(),
  ): Promise<DeviceSessionView[]> {
    const state = await this.sessionState.get(userId);
    if (!state) return [];
    const rows = await this.prisma.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
        // Sessions older than the last global switch no longer renew.
        tokenVersion: state.tokenVersion,
      },
      select: {
        id: true,
        userAgent: true,
        ipMasked: true,
        createdAt: true,
        lastSeenAt: true,
      },
      orderBy: { lastSeenAt: 'desc' },
      take: MAX_LISTED_SESSIONS,
    });
    return rows.map((row) => ({
      ...row,
      current: row.id === currentSessionId,
    }));
  }
}

/**
 * Periodic cleanup (called by the cron in RemindersService): deletes sessions
 * whose refresh has expired and those revoked more than
 * REVOKED_SESSION_RETENTION_MS ago. Standalone function (only needs Prisma) so
 * the reminders module does not have to import AuthModule.
 */
export async function deleteStaleUserSessions(
  prisma: Pick<PrismaService, 'userSession'>,
  now: Date = new Date(),
): Promise<number> {
  const { count } = await prisma.userSession.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: now } },
        {
          revokedAt: {
            lt: new Date(now.getTime() - REVOKED_SESSION_RETENTION_MS),
          },
        },
      ],
    },
  });
  return count;
}
