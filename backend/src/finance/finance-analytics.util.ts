// Materializes the rules into occurrences and groups them by week/month. Pure.

import {
  FinanceEntryKind,
  FinanceFrequency,
  type FinanceEntry,
} from '@prisma/client';
import { addUtcDays, parseDateKey, toDateKey } from '../common/date-key.util';
import { resolveFrequency, scheduleInRange } from './finance-schedule.util';
import {
  ANALYTICS_TOP_CATEGORIES,
  MONTHS_PER_YEAR,
  PERCENT_DECIMALS,
  PERCENT_SCALE,
  WEEKS_PER_YEAR,
  type AnalyticsGranularity,
  type OccurrenceReason,
} from './finance.constants';

export type EntryRow = Pick<
  FinanceEntry,
  | 'id'
  | 'kind'
  | 'amountCents'
  | 'category'
  | 'note'
  | 'date'
  | 'recurring'
  | 'frequency'
  | 'payDayRule'
  | 'payDay'
  | 'endDate'
  | 'accountId'
  | 'skipFirstOccurrences'
  | 'paidInArrearsMonths'
  | 'withheldCents'
  | 'isOwed'
  | 'receivedAt'
>;

export interface FinanceOccurrence {
  entryId: string;
  /** YYYY-MM-DD (Lisbon day). */
  date: string;
  kind: FinanceEntryKind;
  amountCents: number;
  category: string;
  note: string | null;
  accountId: string | null;
  frequency: FinanceFrequency | null;
  /** true = has not happened yet (date after today). */
  projected: boolean;
  /** REGULAR, or the first one with withholding / the withholding release. */
  reason: OccurrenceReason;
}

/** Occurrences of all entries in [from, to), by date. */
export function materialize(
  entries: EntryRow[],
  from: Date,
  to: Date,
  today: Date,
): FinanceOccurrence[] {
  const out: FinanceOccurrence[] = [];
  for (const e of entries) {
    // A debt still to be received counts for nothing (see finance-owed.util).
    if (e.isOwed && !e.receivedAt) continue;
    const frequency = resolveFrequency(e);
    for (const o of scheduleInRange(e, from, to)) {
      out.push({
        entryId: e.id,
        date: toDateKey(o.date),
        kind: e.kind,
        amountCents: o.amountCents,
        category: e.category,
        note: e.note,
        accountId: e.accountId,
        frequency,
        projected: o.date > today,
        reason: o.reason,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Soma liquida (entradas - saidas). */
export function netOf(occurrences: FinanceOccurrence[]): number {
  return occurrences.reduce(
    (sum, o) =>
      sum +
      (o.kind === FinanceEntryKind.INCOME ? o.amountCents : -o.amountCents),
    0,
  );
}

const DAYS_PER_WEEK = 7;
const MONDAY_OFFSET = 6;
const MONTH_KEY_LENGTH = 'YYYY-MM'.length;

export const monthKey = (d: Date) => toDateKey(d).slice(0, MONTH_KEY_LENGTH);

interface BucketShape {
  start: (d: Date) => Date;
  next: (start: Date) => Date;
  key: (start: Date) => string;
}

// Weeks start on Monday (ISO). The week key is the Monday date.
const BUCKETS: Record<AnalyticsGranularity, BucketShape> = {
  week: {
    start: (d) =>
      addUtcDays(d, -((d.getUTCDay() + MONDAY_OFFSET) % DAYS_PER_WEEK)),
    next: (s) => addUtcDays(s, DAYS_PER_WEEK),
    key: toDateKey,
  },
  month: {
    start: (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)),
    next: (s) => new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + 1, 1)),
    key: monthKey,
  },
};

export interface AnalyticsBucket {
  /** YYYY-MM (month) or YYYY-MM-DD of the Monday (week). */
  key: string;
  /** First and last day (inclusive) of the bucket, clipped to [from, to]. */
  start: string;
  end: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  /** Part of income/expense that has not happened yet. */
  projectedIncomeCents: number;
  projectedExpenseCents: number;
  expensesByCategory: Record<string, number>;
}

/** Buckets of [from, to) (to exclusive) with the occurrence sums. */
export function bucketize(
  occurrences: FinanceOccurrence[],
  from: Date,
  to: Date,
  granularity: AnalyticsGranularity,
): AnalyticsBucket[] {
  const shape = BUCKETS[granularity];
  const buckets: AnalyticsBucket[] = [];
  const byKey = new Map<string, AnalyticsBucket>();
  for (let s = shape.start(from); s < to; s = shape.next(s)) {
    const end = shape.next(s);
    const bucket: AnalyticsBucket = {
      key: shape.key(s),
      start: toDateKey(s < from ? from : s),
      end: toDateKey(addUtcDays(end < to ? end : to, -1)),
      incomeCents: 0,
      expenseCents: 0,
      netCents: 0,
      projectedIncomeCents: 0,
      projectedExpenseCents: 0,
      expensesByCategory: {},
    };
    buckets.push(bucket);
    byKey.set(bucket.key, bucket);
  }
  for (const o of occurrences) {
    const day = parseDateKey(o.date);
    const bucket = byKey.get(shape.key(shape.start(day)));
    if (!bucket) continue;
    if (o.kind === FinanceEntryKind.INCOME) {
      bucket.incomeCents += o.amountCents;
      if (o.projected) bucket.projectedIncomeCents += o.amountCents;
    } else {
      bucket.expenseCents += o.amountCents;
      if (o.projected) bucket.projectedExpenseCents += o.amountCents;
      bucket.expensesByCategory[o.category] =
        (bucket.expensesByCategory[o.category] ?? 0) + o.amountCents;
    }
    bucket.netCents = bucket.incomeCents - bucket.expenseCents;
  }
  return buckets;
}

export interface TopCategory {
  category: string;
  expenseCents: number;
  /** Percentage of the total expenses of the range (2 decimals). */
  sharePercent: number;
}

export function topCategories(
  buckets: AnalyticsBucket[],
  limit = ANALYTICS_TOP_CATEGORIES,
): TopCategory[] {
  const totals: Record<string, number> = {};
  for (const b of buckets) {
    for (const [category, cents] of Object.entries(b.expensesByCategory)) {
      totals[category] = (totals[category] ?? 0) + cents;
    }
  }
  const all = Object.values(totals).reduce((a, b) => a + b, 0);
  const scale = 10 ** PERCENT_DECIMALS;
  return Object.entries(totals)
    .sort(([, a], [, b]) => b - a)
    .slice(0, limit)
    .map(([category, expenseCents]) => ({
      category,
      expenseCents,
      sharePercent: all
        ? Math.round((expenseCents / all) * PERCENT_SCALE * scale) / scale
        : 0,
    }));
}

// Equivalent monthly cost per frequency (weekly: 52/12 per month).
const MONTHLY_FACTOR: Record<FinanceFrequency, number> = {
  WEEKLY: WEEKS_PER_YEAR / MONTHS_PER_YEAR,
  MONTHLY: 1,
  YEARLY: 1 / MONTHS_PER_YEAR,
};

export function monthlyCostCents(
  amountCents: number,
  frequency: FinanceFrequency,
): number {
  return Math.round(amountCents * MONTHLY_FACTOR[frequency]);
}
