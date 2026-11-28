import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

// Refresh token format: "<sessionId>.<nonce>.<mac>"
// - sessionId: id of the UserSession (the device token "family").
// - nonce: 32 random bytes (the entropy that makes the token unpredictable).
// - mac: HMAC-SHA256 of "<sessionId>.<nonce>" with a server key.
//
// The DB stores only the SHA-256 of the current token. The mac serves reuse
// detection: a token with a valid mac for a session, but which is no longer the
// current one, can only be a token the server issued earlier for that session
// (already rotated). Without the mac, anyone who knew a session id could forge "an
// old token" and revoke it.
const SEPARATOR = '.';
const NONCE_BYTES = 32;
// Domain separation: the mac key derives from JWT_SECRET but is never equal to it
// (a mac never counts as a JWT signature, nor the other way round).
const MAC_KEY_LABEL = 'pmaxing/refresh-token-mac/v1';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface MintedRefreshToken {
  token: string;
  hash: string;
}

export class RefreshTokenCodec {
  private readonly macKey: Buffer;

  constructor(secret: string) {
    if (!secret) {
      throw new Error('Refresh token secret is not defined.');
    }
    this.macKey = createHmac('sha256', secret).update(MAC_KEY_LABEL).digest();
  }

  /** SHA-256 (hex) of the token, the only value that goes to the DB. */
  static hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  mint(sessionId: string): MintedRefreshToken {
    const nonce = randomBytes(NONCE_BYTES).toString('base64url');
    const body = `${sessionId}${SEPARATOR}${nonce}`;
    const token = `${body}${SEPARATOR}${this.mac(body)}`;
    return { token, hash: RefreshTokenCodec.hash(token) };
  }

  /**
   * Id of the session the token belongs to, only if the mac matches (the token
   * was really issued by this server). null for any malformed or forged value.
   */
  parse(token: string | undefined | null): string | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split(SEPARATOR);
    if (parts.length !== 3) return null;
    const [sessionId, nonce, mac] = parts;
    if (!UUID_PATTERN.test(sessionId)) return null;
    if (!BASE64URL_PATTERN.test(nonce) || !BASE64URL_PATTERN.test(mac)) {
      return null;
    }
    const expected = Buffer.from(this.mac(`${sessionId}${SEPARATOR}${nonce}`));
    const given = Buffer.from(mac);
    if (expected.length !== given.length) return null;
    return timingSafeEqual(expected, given) ? sessionId : null;
  }

  private mac(body: string): string {
    return createHmac('sha256', this.macKey).update(body).digest('base64url');
  }
}
