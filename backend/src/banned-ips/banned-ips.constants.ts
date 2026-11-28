import { MS_PER_DAY, MS_PER_HOUR } from '../common/time.constants';

// Ban lengths the admin can pick, in milliseconds. null = permanent. The server
// turns the name into expiresAt, so the date is always in the future and bounded
// (and does not depend on the clock of the admin's browser).
// Mirrored in frontend/src/api/bannedIpsService.ts.
export const BAN_DURATION_MS = {
  ONE_HOUR: MS_PER_HOUR,
  ONE_DAY: MS_PER_DAY,
  ONE_WEEK: 7 * MS_PER_DAY,
  ONE_MONTH: 30 * MS_PER_DAY,
  THREE_MONTHS: 90 * MS_PER_DAY,
  PERMANENT: null,
} as const satisfies Record<string, number | null>;

export type BanDuration = keyof typeof BAN_DURATION_MS;
export const BAN_DURATIONS = Object.keys(BAN_DURATION_MS) as BanDuration[];
// Used when the request has no duration (behaviour from before expiry existed).
export const DEFAULT_BAN_DURATION: BanDuration = 'PERMANENT';
