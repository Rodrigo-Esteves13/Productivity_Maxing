// The backend stores the IP with only the start (IPv4 "a.b.c.x", IPv6 "a:b:c::x").
// Loopback shows up in dev/local proxy as "127.0.0.x" (IPv4) or "0:0:0::x"
// (::1). It is always shown as "localhost" (technical name, the same in all
// languages, so no i18n key). Any other value goes as it came:
// an IP is never reconstructed or widened.
const LOOPBACK_V4_MASKED = /^127\.\d{1,3}\.\d{1,3}\.x$/;
const LOOPBACK_V6_MASKED = '0:0:0::x';
export const LOOPBACK_LABEL = 'localhost';

export function displayMaskedIp(masked: string): string {
  return LOOPBACK_V4_MASKED.test(masked) || masked === LOOPBACK_V6_MASKED ? LOOPBACK_LABEL : masked;
}
