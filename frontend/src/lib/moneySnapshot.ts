import type { FinanceOccurrence, FinanceSummary } from '../api/financeService';

export const SNAPSHOT_RENEWAL_WINDOW_DAYS = 7;
const SUBSCRIPTIONS_CATEGORY = 'SUBSCRIPTIONS';
const MS_PER_DAY = 86_400_000;

/** YYYY-MM-DD + days -> YYYY-MM-DD (UTC arithmetic, no time zone jumps). */
function addDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Next subscription renewal (projected expense of the SUBSCRIPTIONS
 * category) between today and today + `windowDays`, or null.
 */
export function nextSubscriptionRenewal(
  occurrences: FinanceOccurrence[],
  today: string,
  windowDays: number = SNAPSHOT_RENEWAL_WINDOW_DAYS,
): FinanceOccurrence | null {
  const limit = addDays(today, windowDays);
  let best: FinanceOccurrence | null = null;
  for (const occ of occurrences) {
    if (!occ.projected || occ.kind !== 'EXPENSE' || occ.category !== SUBSCRIPTIONS_CATEGORY) continue;
    if (occ.date < today || occ.date > limit) continue;
    if (!best || occ.date < best.date) best = occ;
  }
  return best;
}

/**
 * Month (YYYY-MM) the renewal window also catches, when today +
 * `windowDays` already falls in the following month; otherwise null (current month is enough).
 */
export function renewalSpilloverMonth(today: string, windowDays: number = SNAPSHOT_RENEWAL_WINDOW_DAYS): string | null {
  const limitMonth = addDays(today, windowDays).slice(0, 7);
  return limitMonth === today.slice(0, 7) ? null : limitMonth;
}

/** Occurrences of the current month plus the following one (if any), without duplicates. */
export function mergeRenewalOccurrences(current: FinanceOccurrence[], next: FinanceOccurrence[] | null): FinanceOccurrence[] {
  if (!next || next.length === 0) return current;
  const seen = new Set(current.map((o) => `${o.entryId}|${o.date}`));
  return [...current, ...next.filter((o) => !seen.has(`${o.entryId}|${o.date}`))];
}

/** Sum of overdue amounts (today's value) and how many there are. */
export function overdueOwed(owed: FinanceSummary['owed']): { count: number; totalCents: number } {
  const late = owed.items.filter((item) => item.overdue);
  return { count: late.length, totalCents: late.reduce((sum, item) => sum + item.valueTodayCents, 0) };
}

/** No accounts, entries or amounts owed: nothing to show. */
export function hasFinanceData(summary: FinanceSummary): boolean {
  return summary.accounts.length > 0 || summary.entries.length > 0 || summary.holdings.length > 0;
}
