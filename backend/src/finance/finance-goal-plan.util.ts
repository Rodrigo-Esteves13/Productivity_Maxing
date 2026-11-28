// Goal plans: how much is left, how much per month until the due date and whether
// the set fits in the average surplus. Pure (no Prisma or clock). Only
// arithmetic on what the person wrote: it is not advice.

import { FinanceEntryKind, type FinanceFrequency } from '@prisma/client';
import { parseDateKey, toDateKey } from '../common/date-key.util';
import { monthKey, monthlyCostCents } from './finance-analytics.util';
import {
  GOAL_CONTRIBUTION_CATEGORIES,
  GOAL_PLAN_SOURCES,
  GOAL_PLAN_STATUSES,
  MIN_SURPLUS_HISTORY_MONTHS,
  MONTHS_PER_YEAR,
  SURPLUS_SOURCES,
  type GoalPlanSource,
  type GoalPlanStatus,
  type SurplusSource,
} from './finance.constants';

type Flow = { kind: FinanceEntryKind; amountCents: number; category: string };

export interface SurplusEstimate {
  /** Monthly average of income - expenses (excluding those that go to goals). */
  monthlyCents: number;
  source: SurplusSource;
  /** Months of the window with at least one transaction. */
  monthsOfData: number;
  /** Fewer than MIN_SURPLUS_HISTORY_MONTHS months with data. */
  lowConfidence: boolean;
}

const isContribution = (category: string) =>
  (GOAL_CONTRIBUTION_CATEGORIES as readonly string[]).includes(category);

// Income adds, expense subtracts; expenses toward goals do not count.
const signed = (f: Flow) =>
  f.kind === FinanceEntryKind.INCOME
    ? f.amountCents
    : isContribution(f.category)
      ? 0
      : -f.amountCents;

/**
 * Average monthly surplus. With enough history: average of the window months
 * that have transactions (only those that already happened). Otherwise: rules
 * that repeat (equivalent monthly cost), with lowConfidence.
 */
export function estimateSurplus(
  history: (Flow & { date: string; projected: boolean })[],
  monthKeys: string[],
  recurring: (Flow & { frequency: FinanceFrequency })[],
): SurplusEstimate {
  const byMonth = new Map<string, number>();
  for (const o of history) {
    const key = monthKey(parseDateKey(o.date));
    if (o.projected || !monthKeys.includes(key)) continue;
    byMonth.set(key, (byMonth.get(key) ?? 0) + signed(o));
  }
  const monthsOfData = byMonth.size;
  const lowConfidence = monthsOfData < MIN_SURPLUS_HISTORY_MONTHS;
  if (!lowConfidence) {
    const sum = [...byMonth.values()].reduce((a, b) => a + b, 0);
    return {
      monthlyCents: Math.round(sum / monthsOfData),
      source: SURPLUS_SOURCES.HISTORY,
      monthsOfData,
      lowConfidence,
    };
  }
  const monthlyCents = recurring.reduce(
    (sum, r) =>
      sum +
      signed({
        ...r,
        amountCents: monthlyCostCents(r.amountCents, r.frequency),
      }),
    0,
  );
  return {
    monthlyCents,
    source: SURPLUS_SOURCES.RECURRING,
    monthsOfData,
    lowConfidence,
  };
}

export interface GoalInput {
  id: string;
  targetCents: number;
  savedCents: number;
  deadline: Date | null;
  monthlyPlanCents: number | null;
  createdAt: Date;
}

export interface GoalPlan {
  goalId: string;
  remainingCents: number;
  /** null without due date; 0 = due today or already past; otherwise at least 1. */
  monthsLeft: number | null;
  /** ceil(remaining / monthsLeft); past due date = everything that is left. */
  requiredMonthlyCents: number | null;
  monthlyPlanCents: number | null;
  /** Part of the surplus assigned to this goal (by urgency). */
  suggestedMonthlyCents: number;
  /** monthlyPlanCents if present, otherwise suggestedMonthlyCents. */
  plannedMonthlyCents: number;
  planSource: GoalPlanSource;
  /** YYYY-MM-DD at this pace; null if the pace is 0 or it is already done. */
  projectedCompletionDate: string | null;
  overdue: boolean;
  status: GoalPlanStatus;
}

export interface GoalPlanSummary {
  surplus: SurplusEstimate;
  /** max(0, surplus.monthlyCents). */
  availableMonthlyCents: number;
  /** Sum of requiredMonthlyCents of the goals with a due date in the future. */
  totalRequiredMonthlyCents: number;
  /** Sum of the monthlyPlanCents written by the person (unfinished goals). */
  totalPlannedMonthlyCents: number;
  allocationRealistic: boolean;
  planRealistic: boolean;
  /** max(0, totalRequired - available). */
  shortfallCents: number;
  /** Nearest due date first; then those without due date, in equal parts. */
  suggestedSplit: { goalId: string; suggestedMonthlyCents: number }[];
  overdueGoalIds: string[];
}

const daysInMonth = (y: number, m: number) =>
  new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** today + n months, clipped to the end of short months. */
export function addUtcMonths(d: Date, n: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const target = new Date(Date.UTC(y, m, 1));
  const day = Math.min(
    d.getUTCDate(),
    daysInMonth(target.getUTCFullYear(), target.getUTCMonth()),
  );
  return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), day));
}

const monthIndex = (d: Date) =>
  d.getUTCFullYear() * MONTHS_PER_YEAR + d.getUTCMonth();

/**
 * Calendar months until the due date, rounded up (Nov 1 to Feb 1 =
 * 3; Nov 1 to Dec 31 = 2). Due today or past = 0; in the future, at least 1.
 */
export function monthsUntil(today: Date, deadline: Date): number {
  if (deadline <= today) return 0;
  const whole = monthIndex(deadline) - monthIndex(today);
  const partial = deadline.getUTCDate() > today.getUTCDate() ? 1 : 0;
  return Math.max(1, whole + partial);
}

const byUrgency = (a: GoalInput, b: GoalInput) =>
  (a.deadline?.getTime() ?? 0) - (b.deadline?.getTime() ?? 0) ||
  a.createdAt.getTime() - b.createdAt.getTime();

/**
 * Plan of each goal and of the set. The suggestion splits the surplus:
 * first the nearest due dates (up to what is required), then what is left
 * in equal parts across goals without a due date (up to what they still need).
 * Goals past their due date are left out of the split (overdue).
 */
export function planGoals(
  goals: GoalInput[],
  surplus: SurplusEstimate,
  today: Date,
): { goalPlans: GoalPlan[]; goalPlanSummary: GoalPlanSummary } {
  const available = Math.max(0, surplus.monthlyCents);
  const base = goals.map((g) => {
    const remainingCents = Math.max(0, g.targetCents - g.savedCents);
    const monthsLeft = g.deadline ? monthsUntil(today, g.deadline) : null;
    const requiredMonthlyCents =
      monthsLeft === null
        ? null
        : monthsLeft === 0
          ? remainingCents
          : Math.ceil(remainingCents / monthsLeft);
    return { g, remainingCents, monthsLeft, requiredMonthlyCents };
  });
  const active = base.filter((b) => b.remainingCents > 0);
  const withDeadline = active
    .filter((b) => b.monthsLeft !== null && b.monthsLeft > 0)
    .sort((a, b) => byUrgency(a.g, b.g));
  const noDeadline = active.filter((b) => b.monthsLeft === null);

  const suggested = new Map<string, number>();
  let left = available;
  for (const b of withDeadline) {
    const give = Math.min(b.requiredMonthlyCents ?? 0, left);
    suggested.set(b.g.id, give);
    left -= give;
  }
  noDeadline.forEach((b, i) => {
    const share = Math.floor(left / (noDeadline.length - i));
    const give = Math.min(share, b.remainingCents);
    suggested.set(b.g.id, give);
    left -= give;
  });

  const goalPlans = base.map((b): GoalPlan => {
    const suggestedMonthlyCents = suggested.get(b.g.id) ?? 0;
    const planned = b.g.monthlyPlanCents ?? suggestedMonthlyCents;
    const overdue = b.monthsLeft === 0 && b.remainingCents > 0;
    return {
      goalId: b.g.id,
      remainingCents: b.remainingCents,
      monthsLeft: b.monthsLeft,
      requiredMonthlyCents: b.requiredMonthlyCents,
      monthlyPlanCents: b.g.monthlyPlanCents,
      suggestedMonthlyCents,
      plannedMonthlyCents: planned,
      planSource:
        b.g.monthlyPlanCents === null
          ? GOAL_PLAN_SOURCES.SUGGESTED
          : GOAL_PLAN_SOURCES.USER,
      projectedCompletionDate:
        b.remainingCents > 0 && planned > 0
          ? toDateKey(
              addUtcMonths(today, Math.ceil(b.remainingCents / planned)),
            )
          : null,
      overdue,
      status: statusOf(
        b.remainingCents,
        b.requiredMonthlyCents,
        overdue,
        planned,
        available,
      ),
    };
  });

  const totalRequiredMonthlyCents = withDeadline.reduce(
    (a, b) => a + (b.requiredMonthlyCents ?? 0),
    0,
  );
  const totalPlannedMonthlyCents = active.reduce(
    (a, b) => a + (b.g.monthlyPlanCents ?? 0),
    0,
  );
  return {
    goalPlans,
    goalPlanSummary: {
      surplus,
      availableMonthlyCents: available,
      totalRequiredMonthlyCents,
      totalPlannedMonthlyCents,
      allocationRealistic: totalRequiredMonthlyCents <= available,
      planRealistic: totalPlannedMonthlyCents <= available,
      shortfallCents: Math.max(0, totalRequiredMonthlyCents - available),
      suggestedSplit: [...withDeadline, ...noDeadline].map((b) => ({
        goalId: b.g.id,
        suggestedMonthlyCents: suggested.get(b.g.id) ?? 0,
      })),
      overdueGoalIds: goalPlans.filter((p) => p.overdue).map((p) => p.goalId),
    },
  };
}

// Order: done, no due date, impossible (past due date or more than the whole
// surplus), at risk (pace below what is required), on track.
function statusOf(
  remaining: number,
  required: number | null,
  overdue: boolean,
  planned: number,
  available: number,
): GoalPlanStatus {
  if (remaining === 0) return GOAL_PLAN_STATUSES.DONE;
  if (required === null) return GOAL_PLAN_STATUSES.NO_DEADLINE;
  if (overdue || required > available) return GOAL_PLAN_STATUSES.UNREALISTIC;
  if (planned < required) return GOAL_PLAN_STATUSES.AT_RISK;
  return GOAL_PLAN_STATUSES.ON_TRACK;
}

/** YYYY-MM keys of the N full months before the month of `today`. */
export function historyMonthKeys(today: Date, months: number): string[] {
  const keys: string[] = [];
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1),
  );
  for (let i = months; i >= 1; i--)
    keys.push(monthKey(addUtcMonths(start, -i)));
  return keys;
}
