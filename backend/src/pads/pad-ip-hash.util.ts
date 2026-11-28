import { createHmac } from 'crypto';

const HASH_LENGTH = 32;

// HMAC of the IP of whoever saves a pad without an account: moderation sees that the
// same origin filled several pads with junk, without ever storing the IP. Key DERIVED
// from JWT_SECRET with its own label (same pattern as visits to shared
// notes, NotebookService.visitorKey): the same secret does not serve two
// purposes. Without IP or secret, stores nothing.
export function hashPadIp(ip: string | undefined): string | null {
  const base = process.env.JWT_SECRET;
  if (!base || !ip) return null;
  const key = createHmac('sha256', base).update('pad-ip-v1').digest();
  return createHmac('sha256', key)
    .update(ip)
    .digest('hex')
    .slice(0, HASH_LENGTH);
}
