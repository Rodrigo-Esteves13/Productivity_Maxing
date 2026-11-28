import { isIP } from 'net';
import { USER_AGENT_MAX_LENGTH } from './session.constants';

// How many leading groups of an IPv6 are shown (/48 = 3 groups of 16 bits:
// enough for "same network/provider", never identifies the home or device).
const IPV6_KEPT_GROUPS = 3;
const IPV6_TOTAL_GROUPS = 8;
const IPV4_MAPPED_PREFIX = '::ffff:';
// Control characters never go to the DB or to the device list.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

function maskIpv4(ip: string): string {
  const octets = ip.split('.');
  return `${octets.slice(0, 3).join('.')}.x`;
}

// Expands "::" to the 8 groups, to always cut at the same place.
function expandIpv6(ip: string): string[] {
  const withoutZone = ip.split('%')[0];
  const [head, tail] = withoutZone.split('::');
  const headGroups = head ? head.split(':') : [];
  if (tail === undefined) return headGroups;
  const tailGroups = tail ? tail.split(':') : [];
  const missing = IPV6_TOTAL_GROUPS - headGroups.length - tailGroups.length;
  return [...headGroups, ...Array<string>(missing).fill('0'), ...tailGroups];
}

function maskIpv6(ip: string): string {
  const kept = expandIpv6(ip)
    .slice(0, IPV6_KEPT_GROUPS)
    .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ''));
  return `${kept.join(':')}::x`;
}

/**
 * IP prefix only (IPv4 /24, IPv6 /48), so the device list can show "where
 * from" without storing a complete piece of personal data. null if the value
 * is not an IP (e.g. req.ip undefined behind a misconfigured proxy).
 */
export function maskIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  const trimmed = ip.trim();
  const unmapped = trimmed.toLowerCase().startsWith(IPV4_MAPPED_PREFIX)
    ? trimmed.slice(IPV4_MAPPED_PREFIX.length)
    : trimmed;
  const version = isIP(unmapped);
  if (version === 4) return maskIpv4(unmapped);
  if (version === 6) return maskIpv6(unmapped);
  return null;
}

/** User-Agent without control characters and with a fixed maximum length. */
export function truncateUserAgent(
  userAgent: string | undefined | null,
): string | null {
  if (!userAgent) return null;
  const clean = userAgent.replace(CONTROL_CHARS, '').trim();
  return clean ? clean.slice(0, USER_AGENT_MAX_LENGTH) : null;
}
