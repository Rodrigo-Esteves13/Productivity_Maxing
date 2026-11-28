// "Money owed to me": interest and expected value of a debt in the person's
// favor. Pure (no Prisma or clock). Only arithmetic on the values and the
// risk estimate that the person wrote themselves.

import { FinanceInterestKind } from '@prisma/client';
import { addUtcDays, diffUtcDays, toDateKey } from '../common/date-key.util';
import {
  DAYS_PER_YEAR,
  MONTHS_PER_YEAR,
  OWED_LATE_SCENARIO_DAYS,
  PERCENT_SCALE,
} from './finance.constants';

// Growth factor of 1 unit over `days` days at an annual rate (%).
const GROWTH: Record<
  FinanceInterestKind,
  (rate: number, days: number) => number
> = {
  NONE: () => 1,
  SIMPLE: (rate, days) => 1 + (rate / PERCENT_SCALE) * (days / DAYS_PER_YEAR),
  // Compounds monthly; fractional months (days / average days per month).
  MONTHLY_COMPOUND: (rate, days) =>
    (1 + rate / PERCENT_SCALE / MONTHS_PER_YEAR) **
    ((days * MONTHS_PER_YEAR) / DAYS_PER_YEAR),
};

/** Effective type: no type but a rate = SIMPLE; no rate = NONE. */
export function effectiveInterestKind(
  kind: FinanceInterestKind | null,
  ratePct: number | null,
): FinanceInterestKind {
  if (!ratePct) return FinanceInterestKind.NONE;
  return kind ?? FinanceInterestKind.SIMPLE;
}

/** Interest accrued in [from, to] (0 if to <= from), rounded to the cent. */
export function accruedInterestCents(
  principalCents: number,
  ratePct: number | null,
  kind: FinanceInterestKind | null,
  from: Date,
  to: Date,
): number {
  const days = Math.max(0, diffUtcDays(from, to));
  const growth = GROWTH[effectiveInterestKind(kind, ratePct)](
    ratePct ?? 0,
    days,
  );
  return Math.round(principalCents * (growth - 1));
}

export interface OwedInput {
  id: string;
  amountCents: number;
  note: string | null;
  debtorName: string | null;
  /** Day the money was lent (interest start). */
  date: Date;
  expectedDate: Date | null;
  latePaymentRiskPct: number | null;
  interestRatePct: number | null;
  interestKind: FinanceInterestKind | null;
  /** Partial payments already received (the owed principal already deducts them). */
  payments?: { id: string; amountCents: number; paidAt: Date }[];
}

export interface OwedPaymentItem {
  id: string;
  amountCents: number;
  paidAt: string;
}

export interface OwedItem {
  entryId: string;
  debtorName: string | null;
  note: string | null;
  principalCents: number;
  since: string;
  expectedDate: string | null;
  interestKind: FinanceInterestKind;
  interestRatePct: number | null;
  latePaymentRiskPct: number;
  /** Interest from `since` until today (keeps counting after the due date). */
  interestToDateCents: number;
  /** principal + juros ate hoje. */
  valueTodayCents: number;
  /** principal + interest up to the due date (or up to today without one). */
  dueValueCents: number;
  /** dueValue x (1 - risk/100). The delay shows in valueToday/lateScenario. */
  expectedValueCents: number;
  overdue: boolean;
  daysLate: number;
  /** Value if paid OWED_LATE_SCENARIO_DAYS after the due date (or today, if past). */
  lateScenario: { date: string; valueCents: number } | null;
  /** Partial payments, from most recent to oldest. */
  payments: OwedPaymentItem[];
  paidCents: number;
}

/** A debt seen today. */
export function owedItem(o: OwedInput, today: Date): OwedItem {
  const kind = effectiveInterestKind(o.interestKind, o.interestRatePct);
  const value = (to: Date) =>
    o.amountCents +
    accruedInterestCents(o.amountCents, o.interestRatePct, kind, o.date, to);
  const valueTodayCents = value(today);
  const dueValueCents = o.expectedDate
    ? value(o.expectedDate)
    : valueTodayCents;
  const overdue = o.expectedDate !== null && o.expectedDate < today;
  const risk = o.latePaymentRiskPct ?? 0;
  const payments = [...(o.payments ?? [])]
    .sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime())
    .map((p) => ({
      id: p.id,
      amountCents: p.amountCents,
      paidAt: toDateKey(p.paidAt),
    }));
  const lateFrom = overdue ? today : o.expectedDate;
  const lateDate = lateFrom
    ? addUtcDays(lateFrom, OWED_LATE_SCENARIO_DAYS)
    : null;
  return {
    entryId: o.id,
    debtorName: o.debtorName,
    note: o.note,
    principalCents: o.amountCents,
    since: toDateKey(o.date),
    expectedDate: o.expectedDate ? toDateKey(o.expectedDate) : null,
    interestKind: kind,
    interestRatePct: o.interestRatePct,
    latePaymentRiskPct: risk,
    interestToDateCents: valueTodayCents - o.amountCents,
    valueTodayCents,
    dueValueCents,
    expectedValueCents: expectedValueCents(dueValueCents, risk),
    overdue,
    daysLate:
      overdue && o.expectedDate ? diffUtcDays(o.expectedDate, today) : 0,
    lateScenario: lateDate
      ? { date: toDateKey(lateDate), valueCents: value(lateDate) }
      : null,
    payments,
    paidCents: payments.reduce((a, p) => a + p.amountCents, 0),
  };
}

/** value x (1 - risk/100), rounded. */
export function expectedValueCents(
  valueCents: number,
  riskPct: number,
): number {
  return Math.round((valueCents * (PERCENT_SCALE - riskPct)) / PERCENT_SCALE);
}

/** `owed` block of the summary. */
export function summarizeOwed(owed: OwedInput[], today: Date) {
  const items = owed.map((o) => owedItem(o, today));
  return {
    items,
    totalOwedCents: items.reduce((a, i) => a + i.valueTodayCents, 0),
    totalRiskWeightedCents: items.reduce((a, i) => a + i.expectedValueCents, 0),
    overdueCount: items.filter((i) => i.overdue).length,
  };
}
