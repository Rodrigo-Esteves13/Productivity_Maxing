import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { hkdfSync, randomBytes, scrypt as scryptCallback } from 'crypto';
import { ApiKeyScope, Role, User } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  API_KEY_CACHE_MAX_ENTRIES,
  API_KEY_CACHE_TTL_MS,
  API_KEY_LAST_USED_DEBOUNCE_MS,
} from '../dto/auth-limits';

// Size of the scrypt hash stored in ApiKey.keyHash, in bytes.
const KEY_HASH_BYTES = 64;
// Entropy of the generated raw key, in bytes.
const RAW_KEY_BYTES = 32;
// Cache key: HKDF-SHA256 of the raw key with a random per-process salt.
const CACHE_KEY_DIGEST = 'sha256';
const CACHE_KEY_BYTES = 32;
const CACHE_KEY_SALT_BYTES = 32;
const CACHE_KEY_INFO = 'pmaxing-api-key-cache-v1';

interface CachedApiKey {
  keyId: string;
  user: User;
  scope: ApiKeyScope;
  expiresAt: number;
  // Last known lastUsed (from the DB or written by this instance).
  lastUsedAt: number | null;
}

// scryptSync blocks the main event loop thread while it runs - on a route called
// on EVERY API key authenticated request
// (ApiKeyStrategy.validate -> validateApiKey), that means concurrent requests from
// other users all wait behind a single hash computation. The async version runs in
// the libuv thread pool, without blocking the rest of the app.
// Manual wrapper instead of promisify(): promisify infers `unknown` from the last
// scrypt overload. Here the return type is explicit (Buffer).
const scrypt = (
  password: string,
  salt: string,
  keylen: number,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });

// API key management (for Postman/external scripts) and the validation done on
// every request authenticated by x-api-key.
//
// Cache (S-09): the agent polls and each request paid a scrypt and a DB read. A
// valid key stays in memory for API_KEY_CACHE_TTL_MS, indexed by
// HKDF-SHA256(raw key, random salt of this process). The raw key is never stored:
// it has 256 bits of entropy (it is not a password), so a KDF for high-entropy key
// material (RFC 5869) is the right one, and the per-process salt means the cache
// key is useless outside this instance. Only valid keys get in: an invalid key is
// never positively cached. Ban/suspension is still immediate because
// ApiKeyStrategy queries AccountStatusService on every request, with or without
// cache. Revoking invalidates immediately on this instance; the short TTL covers
// the rest (account deleted, role change, another instance, see S-34). Expired
// entries leave on each write and on a periodic sweep (without depending on a read
// of the same key). Per-IP failures live in api-key-failure.tracker.ts.
@Injectable()
export class ApiKeyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ApiKeyService.name);
  private readonly cache = new Map<string, CachedApiKey>();
  private readonly cacheKeySalt = randomBytes(CACHE_KEY_SALT_BYTES);
  private sweepTimer: NodeJS.Timeout | null = null;
  // Bumped on each revoke: a validation that read the DB before the revoke cannot
  // put the revoked key back into the cache after the revoke cleared it.
  private cacheEpoch = 0;

  constructor(private prisma: PrismaService) {}

  onModuleInit(): void {
    this.sweepTimer = setInterval(
      () => this.pruneExpired(Date.now()),
      API_KEY_CACHE_TTL_MS,
    );
    // Does not keep the process alive (tests, shutdown).
    this.sweepTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = null;
    this.cache.clear();
  }

  get cachedKeys(): number {
    return this.cache.size;
  }

  // Never returns keyHash - the raw key only exists once, at creation time (see
  // generateApiKey), exactly as GitHub does with personal access tokens. This is
  // only for the user to see what they have already created and decide what to
  // revoke.
  async listApiKeys(userId: string) {
    return this.prisma.apiKey.findMany({
      where: { userId },
      select: {
        id: true,
        name: true,
        scope: true,
        createdAt: true,
        lastUsed: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async generateApiKey(
    userId: string,
    name: string,
    requestedScope: ApiKeyScope,
    requesterRole: Role,
  ) {
    // Defense in depth: never trust the requested scope blindly, even
    // though the DTO/controller should already be doing this check. Only
    // an ADMIN user can ever mint an ADMIN-scoped key - a regular user
    // requesting ADMIN scope silently gets TASKS instead of a 403, same
    // as how a non-admin can't make themselves admin some other way.
    const scope =
      requestedScope === 'ADMIN' && requesterRole === 'ADMIN'
        ? 'ADMIN'
        : 'TASKS';

    // 32 bytes of pure entropy
    const rawToken = randomBytes(RAW_KEY_BYTES).toString('base64url');

    // We use the server secret as a "salt" to keep the environment secure.
    // No fallback: if it is missing in production, it is better for the app not to
    // start (see validation in main.ts) than to sign API keys with a public,
    // predictable secret.
    const secret = this.requireApiKeySecret();

    const keyHash = (await scrypt(rawToken, secret, KEY_HASH_BYTES)).toString(
      'hex',
    );

    await this.prisma.apiKey.create({
      data: { userId, keyHash, name, scope },
    });

    this.logger.log(`API key generated for user: ${userId} (scope: ${scope})`);
    return { apiKey: rawToken };
  }

  async validateApiKey(
    incomingToken: string,
  ): Promise<{ user: User; scope: ApiKeyScope } | null> {
    const secret = this.requireApiKeySecret();

    const cacheKey = this.cacheKeyOf(incomingToken);
    const cached = this.readCache(cacheKey);
    if (cached) {
      this.touchLastUsed(cached);
      return { user: cached.user, scope: cached.scope };
    }

    const epoch = this.cacheEpoch;
    // We repeat the same computation (now async) to verify
    const keyHash = (
      await scrypt(incomingToken, secret, KEY_HASH_BYTES)
    ).toString('hex');

    const apiKeyRecord = await this.prisma.apiKey.findUnique({
      where: { keyHash },
      include: { user: true },
    });

    if (!apiKeyRecord) {
      this.logger.warn('Failed attempt to use an API key.');
      return null;
    }

    const entry: CachedApiKey = {
      keyId: apiKeyRecord.id,
      user: apiKeyRecord.user,
      scope: apiKeyRecord.scope,
      expiresAt: Date.now() + API_KEY_CACHE_TTL_MS,
      lastUsedAt: apiKeyRecord.lastUsed?.getTime() ?? null,
    };
    this.touchLastUsed(entry);
    if (epoch === this.cacheEpoch) this.writeCache(cacheKey, entry);
    return { user: entry.user, scope: entry.scope };
  }

  // lastUsed is informational only (key list): one write every
  // API_KEY_LAST_USED_DEBOUNCE_MS is enough, instead of one per request.
  private touchLastUsed(entry: CachedApiKey): void {
    const now = Date.now();
    if (
      entry.lastUsedAt !== null &&
      now - entry.lastUsedAt < API_KEY_LAST_USED_DEBOUNCE_MS
    ) {
      return;
    }
    entry.lastUsedAt = now;
    // updateMany: the key may have been revoked meanwhile (0 rows, no error).
    this.prisma.apiKey
      .updateMany({
        where: { id: entry.keyId },
        data: { lastUsed: new Date(now) },
      })
      .catch((e: unknown) =>
        this.logger.error(
          'Error updating lastUsed of the API key',
          e instanceof Error ? e.message : String(e),
        ),
      );
  }

  private cacheKeyOf(rawKey: string): string {
    return Buffer.from(
      hkdfSync(
        CACHE_KEY_DIGEST,
        rawKey,
        this.cacheKeySalt,
        CACHE_KEY_INFO,
        CACHE_KEY_BYTES,
      ),
    ).toString('hex');
  }

  // Simple LRU: the Map keeps insertion order, so reinserting on a hit puts the entry
  // at the end and the first one is always the least used.
  private readCache(cacheKey: string): CachedApiKey | null {
    const entry = this.cache.get(cacheKey);
    if (!entry) return null;
    this.cache.delete(cacheKey);
    if (entry.expiresAt <= Date.now()) return null;
    this.cache.set(cacheKey, entry);
    return entry;
  }

  private writeCache(cacheKey: string, entry: CachedApiKey): void {
    this.pruneExpired(Date.now());
    this.cache.delete(cacheKey);
    this.cache.set(cacheKey, entry);
    for (const oldest of this.cache.keys()) {
      if (this.cache.size <= API_KEY_CACHE_MAX_ENTRIES) return;
      this.cache.delete(oldest);
    }
  }

  // At most API_KEY_CACHE_MAX_ENTRIES entries: a linear sweep is enough.
  private pruneExpired(now: number): void {
    for (const [cacheKey, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(cacheKey);
    }
  }

  private invalidateKey(keyId: string): void {
    this.cacheEpoch += 1;
    for (const [cacheKey, entry] of this.cache) {
      if (entry.keyId === keyId) this.cache.delete(cacheKey);
    }
  }

  private requireApiKeySecret(): string {
    const secret = process.env.API_KEY_SECRET;
    if (!secret) {
      // Fail loudly instead of signing/verifying API keys with a predictable value - the
      // startup validation in main.ts should already have prevented the app from getting
      // here, this is a second line of defence.
      throw new Error(
        'API_KEY_SECRET is not defined. It is not safe to generate or validate API Keys without it.',
      );
    }
    return secret;
  }

  // Name only: the hash and the scope never change (the cache does not store the name).
  async renameApiKey(userId: string, keyId: string, name: string) {
    const { count } = await this.prisma.apiKey.updateMany({
      where: { id: keyId, userId },
      data: { name },
    });
    if (count === 0) throw new NotFoundException('API Key not found.');
    return { id: keyId, name };
  }

  async revokeApiKey(userId: string, keyId: string) {
    await this.prisma.apiKey.delete({
      where: { id: keyId, userId },
    });
    // Immediate: the cache cannot keep the key alive for even one more request.
    this.invalidateKey(keyId);
    this.logger.log(`API Key revogada. KeyID: ${keyId}`);
  }
}
