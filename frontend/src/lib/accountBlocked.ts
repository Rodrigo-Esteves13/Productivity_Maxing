// Pure rules of the blocked account screen.
import { MINUTES_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE } from './timeConstants';
import type { AccountStatusInfo } from '../types/models';

export type BlockedSeverity = 'banned' | 'suspended' | 'lifted' | 'neutral';

// null = no data yet.
export function blockedSeverity(status: AccountStatusInfo['status'] | null): BlockedSeverity {
  if (status === null) return 'neutral';
  if (status === 'BANNED') return 'banned';
  return status === 'SUSPENDED' ? 'suspended' : 'lifted';
}

// "3d 4h", "6h 12m", "12m" - used both for the time until the end of the
// suspension and for the cooldown until the 3rd appeal. Rounded to
// minutes: a timer counting seconds is not worth it here.
export function formatRemaining(targetIso: string, now: number = Date.now()): string {
  const ms = new Date(targetIso).getTime() - now;
  if (ms <= 0) return 'any moment now';
  const minutes = Math.floor(ms / MS_PER_MINUTE);
  const days = Math.floor(minutes / MINUTES_PER_DAY);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  const mins = minutes % MINUTES_PER_HOUR;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

// An appeal "in force" is what the backend already confirms as unresolved
// (data.appeal), with justSubmittedAt only as an optimistic fallback for
// the short window between the submit and the refresh that follows it. Without
// this priority order, the background poll could never show a
// resolution: justSubmittedAt would keep "winning" forever after
// the user submitted once.
export function appealState(
  data: Pick<AccountStatusInfo, 'appeal' | 'appealAvailability'>,
  justSubmittedAt: string | null,
  now: number = Date.now(),
) {
  const pendingAppeal =
    data.appeal && !data.appeal.resolvedAt
      ? data.appeal
      : !data.appeal && justSubmittedAt
        ? { createdAt: justSubmittedAt }
        : null;
  const resolvedAppeal = !pendingAppeal && data.appeal?.resolvedAt ? data.appeal : null;

  const availability = data.appealAvailability;
  const cooldownActive =
    !!availability?.nextAppealAllowedAt && new Date(availability.nextAppealAllowedAt).getTime() > now;
  const canSubmitNewAppeal = !pendingAppeal && !availability?.appealsExhausted && !cooldownActive;

  return { pendingAppeal, resolvedAppeal, availability, cooldownActive, canSubmitNewAppeal };
}
