import { randomBytes, createCipheriv, createDecipheriv } from 'crypto';

/**
 * Encrypts the OAuth accessToken/refreshToken (Google/GitHub/Discord) before
 * saving them in the `Identity` table, so that a dump of the Supabase
 * database (e.g. stolen backup, misconfigured RLS, direct Postgres access)
 * does not expose the tokens in plain text. Only someone who also has the
 * TOKEN_ENCRYPTION_KEY (which lives only in the backend environment
 * variables, never in the DB) can decrypt them.
 *
 * AES-256-GCM: authenticated symmetric cipher. Each encrypted value has a
 * random 12 byte IV (nonce) + a 16 byte authTag, so that:
 *   - the same plaintext token never produces the same ciphertext twice
 *     (protects against pattern analysis);
 *   - any change to the ciphertext (bit-flipping) is detected and rejected on
 *     decryption (authenticity, not only confidentiality).
 *
 * Format stored in the DB (all in base64): iv (12 bytes) || authTag (16
 * bytes) || ciphertext.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const KEY_LENGTH_BYTES = 32; // AES-256 requires a 32 byte key

function getEncryptionKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    // Fails loud and clear, as we already do for JWT_SECRET and
    // API_KEY_SECRET (see assertRequiredEnvVars in main.ts): never
    // write/read OAuth tokens with an empty or predictable key.
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is not defined. It is not safe to encrypt/decrypt OAuth tokens without it.',
    );
  }

  const key = Buffer.from(raw, 'base64');
  if (key.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      `Invalid TOKEN_ENCRYPTION_KEY: it must be a base64 string that decodes to exactly ${KEY_LENGTH_BYTES} bytes (AES-256). ` +
        `Generate a new one with: openssl rand -base64 32`,
    );
  }

  return key;
}

/** Encrypts a plaintext string. Returns the base64 encoded result. */
export function encryptToken(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, ciphertext]).toString('base64');
}

/** Decrypts a string previously encrypted by encryptToken(). */
export function decryptToken(encoded: string): string {
  const key = getEncryptionKey();
  const raw = Buffer.from(encoded, 'base64');

  if (raw.length < IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Invalid or corrupted encrypted value.');
  }

  const iv = raw.subarray(0, IV_LENGTH_BYTES);
  const authTag = raw.subarray(
    IV_LENGTH_BYTES,
    IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES,
  );
  const ciphertext = raw.subarray(IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES);

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return plaintext.toString('utf8');
}

/** Version of encryptToken() tolerant to null/undefined values. */
export function encryptTokenNullable(
  plaintext: string | null | undefined,
): string | null {
  if (!plaintext) return null;
  return encryptToken(plaintext);
}

/** Version of decryptToken() tolerant to null/undefined values. */
export function decryptTokenNullable(
  encoded: string | null | undefined,
): string | null {
  if (!encoded) return null;
  return decryptToken(encoded);
}
