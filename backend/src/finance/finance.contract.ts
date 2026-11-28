/**
 * Finance API contract (for the frontend). All authenticated (JWT + CSRF on
 * requests that write). Values in cents (Int). Day dates are
 * "YYYY-MM-DD" (Lisbon day); timestamps are ISO 8601. Writes limited
 * to FINANCE_WRITES_PER_MINUTE (60/min); price refresh to 5/min.
 *
 * Routes
 * -----------------------------------------------------------------------
 * GET    /finance?month=YYYY-MM          -> FinanceSummary          (CHANGED: new fields, see below)
 * GET    /finance/export                 -> FinanceExport { currency, truncated, accounts[{id,name}], entries[], owedPayments[] }
 *                                            (NEW; all entries up to MAX_FINANCE_ENTRIES_PER_USER; 10/min;
 *                                            truncated true = entries or owedPayments hit the cap and there is more)
 * POST   /finance/import                 body ImportFinanceEntriesBody -> 200 FinanceImportResult
 *                                            (NEW; up to MAX_FINANCE_IMPORT_ROWS rows, 10/min; Idempotency-Key
 *                                            optional; skips exact duplicates and whatever exceeds the cap)
 * GET    /finance/analytics?granularity=week|month&from=YYYY-MM-DD&to=YYYY-MM-DD
 *                                         -> FinanceAnalytics        (NEW; all optional; to inclusive;
 *                                            default: month, last 6 months up to the end of the current month;
 *                                            maximum 731 days)
 * DELETE /finance/owed-payments/:paymentId -> FinanceOwedPaymentUndoResult (NEW; undoes a partial payment)
 * PUT    /finance/settings               body UpdateFinanceSettingsBody -> FinanceSettings (balanceCents DEPRECATED)
 * POST   /finance/entries                body CreateFinanceEntryBody -> FinanceEntryRow   (CHANGED: new fields)
 * PATCH  /finance/entries/:id            body Partial<CreateFinanceEntryBody> -> FinanceEntryRow (NEW)
 * DELETE /finance/entries/:id            -> 204
 * POST   /finance/accounts               body CreateFinanceAccountBody -> FinanceAccountRow (NEW)
 * PATCH  /finance/accounts/:id           body Partial<CreateFinanceAccountBody> -> FinanceAccountRow (NEW)
 * DELETE /finance/accounts/:id           -> FinanceAccountLinks (linked entries/holdings are left without account)
 * POST   /finance/accounts/restore       body CreateFinanceAccountBody & Partial<FinanceAccountLinks> -> FinanceAccountRow
 * POST   /finance/entries/bulk-delete    body { ids } -> { entries } (restore format)
 * POST   /finance/entries/restore        body { entries } -> { restored: number }
 * POST   /finance/holdings/refresh       -> PriceRefreshResponse    (NEW; each symbol goes to the provider
 *                                            at most every 5 minutes; otherwise uses the cache)
 * POST   /finance/holdings               body CreateFinanceHoldingBody -> FinanceHoldingView (NEW)
 * PATCH  /finance/holdings/:id           body UpdateFinanceHoldingBody -> FinanceHoldingView (NEW)
 * DELETE /finance/holdings/:id           -> 204 (NEW)
 * POST   /finance/goals                  body CreateFinanceGoalBody -> FinanceGoalRow
 * PATCH  /finance/goals/:id              body UpdateFinanceGoalBody -> FinanceGoalRow (CHANGED: kind, monthlyPlanCents)
 * DELETE /finance/goals/:id              -> 204
 *
 * Round 3 (phase 7, feedback): EVERYTHING additive, nothing removed.
 * - Idempotency (double click): the 4 creation POSTs (entries, accounts,
 *   holdings, goals) accept a uuid in the `Idempotency-Key` header OR in the
 *   `clientRequestId` body field (if both are sent they must be equal,
 *   otherwise 400; a header that is not a uuid = 400). Same user + same key in
 *   the last 24h returns the already created row (same status 201, same shape);
 *   key reused after the 24h = 409. Simultaneous requests with the same
 *   key create a single row. Generate a new key per intention to create
 *   (per form opening), reuse it on retries.
 *   PATCHes do NOT accept clientRequestId (400 for unknown field).
 * - Entries: skipFirstOccurrences, paidInArrearsMonths, withheldCents,
 *   and the "money owed to me" block (isOwed...). See CreateFinanceEntryBody.
 * - Occurrences: new field `reason` (REGULAR | WITHHELD_FIRST |
 *   WITHHELD_RELEASE). amountCents already comes with the withholding applied.
 * - GET /finance gains: heldByEmployer, owed, projectionWithOwed, goalPlans,
 *   goalPlanSummary. The plans come in the summary (no route of their own)
 *   because they use the same entries; they are always computed relative to
 *   TODAY, not to the requested `month`.
 *
 * Shape changes on routes that already existed
 * - GET /finance:
 *   - `entries`: only the rows with at least one occurrence in the month (same
 *     as before in practice). Each row gains frequency (already resolved: legacy
 *     recurring=true comes as MONTHLY), payDayRule, payDay, endDate, accountId.
 *   - `totals`: now adds up the OCCURRENCES of the month (a weekly subscription
 *     counts 4-5 times), including future ones (projected). Same format.
 *   - new: occurrences, actualTotals, accounts, holdings, balances, projection.
 *   - `settings.balanceCents` becomes 0 after the automatic migration (the
 *     value goes to a BANK account "Main account"); use balances.totalCents.
 * - POST /finance/entries: accepts frequency/payDayRule/payDay/endDate/
 *   accountId. `recurring` keeps working (true = MONTHLY on the day).
 * - New categories: GROCERIES, CAFE, DINING, SHOPPING, INVESTING, CRYPTO.
 *
 * Rules
 * - Balances are written by hand per account. Entries NEVER touch the balance
 *   of an account; accountId is only a label (filters/analytics).
 * - balances.totalCents = accounts + holdings value + legacy balance
 *   (UNASSIGNED). Accounts/holdings in another currency are not included (no
 *   exchange) and appear in otherCurrencies.
 * - Holding without account: BASE-CURRENCY symbol (BTC-EUR) counts in CRYPTO,
 *   the rest in INVESTMENT. With account: in the account type.
 * - projection: current balance + occurrences after TODAY up to the end of the
 *   requested month (today's are assumed already in the balance). In a future
 *   month it is the planned balance; in a past month it equals the current balance.
 * - Business days = Monday to Friday, no holidays.
 * - Salary rules (only with frequency):
 *   - skipFirstOccurrences N: the first N occurrences, counted from
 *     `date`, do not count (e.g. 1 = "already received this month's"; `date`
 *     is still the anchor). Works with WEEKLY/MONTHLY/YEARLY. 0..60.
 *   - paidInArrearsMonths N (MONTHLY only, 0..3): the work of month M is paid
 *     in month M+N, with the same payDayRule. `date` and `endDate` filter the
 *     work month (anchor), so the last salary arrives after
 *     endDate. Note: FIRST_BUSINESS_DAY_NEXT_MONTH is already a delay of 1; do
 *     not add both by accident.
 *   - withheldCents (only INCOME with repetition): the FIRST occurrence of the
 *     rule (even if skipped by skipFirstOccurrences) pays
 *     amountCents - withheldCents (minimum 0, reason WITHHELD_FIRST). At
 *     endDate there is an extra occurrence of withheldCents (reason
 *     WITHHELD_RELEASE, projected like the others). Without endDate nothing is
 *     returned; the value appears in heldByEmployer (does NOT count in the balance).
 *   - Sending these fields on an entry without the right repetition = 400.
 *     Changing the entry to one-off (frequency null) clears them.
 * - Money owed to me (isOwed, one-off INCOME only):
 *   - While receivedAt is null it does NOT count in anything: not occurrences,
 *     totals, projection, analytics or balance. It only appears in
 *     `owed` and in `projectionWithOwed`.
 *   - `date` = day the money was lent (interest start);
 *     expectedDate = due date (required if there is interest, never before date).
 *   - Interest: annual rate in % (0..100, up to 3 decimals). SIMPLE = linear on
 *     a 365 basis; MONTHLY_COMPOUND = compounds monthly; rate without
 *     interestKind = SIMPLE. Interest keeps counting after the due date.
 *   - latePaymentRiskPct (0..100) is the person's estimate of NOT being paid on
 *     time. expectedValueCents = (principal + interest up to the due date) x
 *     (1 - risk/100).
 *   - Mark as received: PATCH /finance/entries/:id { receivedAt:
 *     "YYYY-MM-DD", amountCents?: received value }. `date` becomes
 *     receivedAt and the entry counts as a normal entry on that day (leaves
 *     `owed`). receivedAt cannot be before `date`.
 *   - Debt fields without isOwed = 400; isOwed false clears them.
 * - Goal plans (pure arithmetic, no advice):
 *   - remaining = max(0, target - saved). monthsLeft = calendar months
 *     until the due date rounded up (at least 1 if in the future; 0 if today
 *     or past = overdue). requiredMonthlyCents = ceil(remaining /
 *     monthsLeft) (overdue: everything that is left).
 *   - Surplus: monthly average (income - expenses) of the last 3 FULL
 *     months with transactions; SAVINGS/INVESTING/CRYPTO expenses do not
 *     count (they are the money that goes to goals). With fewer than 2 months
 *     with data: sum of the active repeating rules (equivalent monthly
 *     cost) and lowConfidence true.
 *   - Suggested split: surplus (minimum 0) first to the nearest due dates
 *     up to what is required, then the rest in equal parts to those without a
 *     due date (up to what they still need). Overdue ones are left out.
 *   - plannedMonthlyCents = monthlyPlanCents (the person's) or the suggestion.
 *     projectedCompletionDate = today + ceil(remaining / planned) months.
 *   - status: DONE (nothing left) > NO_DEADLINE > UNREALISTIC (overdue or
 *     required > whole surplus) > AT_RISK (planned < required) >
 *     ON_TRACK.
 * - Prices: hourly cron (Yahoo Finance). Failures keep the last
 *   price; priceUpdatedAt says how old it is.
 */

import type {
  FinanceAccountType,
  FinanceEntryKind,
  FinanceFrequency,
  FinanceGoalKind,
  FinanceInterestKind,
  FinancePayDayRule,
} from '@prisma/client';
import type {
  AnalyticsGranularity,
  FinanceCategory,
  GoalPlanSource,
  GoalPlanStatus,
  OccurrenceReason,
  SurplusSource,
} from './finance.constants';

type DateKey = string; // YYYY-MM-DD
type IsoDateTime = string;
type Bucket = FinanceAccountType | 'UNASSIGNED';
type Uuid = string;

/** The 4 creation POSTs: alternative to the Idempotency-Key header. */
export interface IdempotentBody {
  clientRequestId?: Uuid;
}

export interface FinanceSettings {
  currency: string;
  /** DEPRECATED: legacy balance still without an account. */
  balanceCents: number;
  monthlyBudgetCents: number | null;
  leisureBudgetCents: number | null;
}

export interface UpdateFinanceSettingsBody {
  currency?: string;
  /** DEPRECATED: preferir contas. */
  balanceCents?: number;
  monthlyBudgetCents?: number | null;
  leisureBudgetCents?: number | null;
}

export interface CreateFinanceEntryBody extends IdempotentBody {
  kind: FinanceEntryKind;
  amountCents: number; // 1..MAX
  category: FinanceCategory;
  note?: string; // <= 120
  /** Single occurrence, or the first possible one of a rule. */
  date: DateKey;
  /** DEPRECATED: true = MONTHLY. frequency wins if both are sent. */
  recurring?: boolean;
  /** null/absent = once. */
  frequency?: FinanceFrequency | null;
  /** Only with MONTHLY. null = same day as `date` (clipped to the month end). */
  payDayRule?: FinancePayDayRule | null;
  /** 1..31, only with FIXED_DAY. null = day of `date`. */
  payDay?: number | null;
  /** Inclusive. Cancelling a subscription = by endDate. */
  endDate?: DateKey | null;
  accountId?: string | null;
  /** 0..60, only with frequency. Default 0. */
  skipFirstOccurrences?: number;
  /** 0..3, MONTHLY only. Default 0. */
  paidInArrearsMonths?: number;
  /** 1..MAX, only INCOME with frequency. null = no withholding. */
  withheldCents?: number | null;
  /** Money owed to me. Only INCOME with frequency null. */
  isOwed?: boolean;
  debtorName?: string | null; // <= 80
  /** Due date. Required with interest. */
  expectedDate?: DateKey | null;
  /** 0..100 inteiro. */
  latePaymentRiskPct?: number | null;
  /** 0..100, up to 3 decimals (4.5 = 4.5% per year). */
  interestRatePct?: number | null;
  interestKind?: FinanceInterestKind | null;
  /** Marcar como recebido (normalmente via PATCH). */
  receivedAt?: DateKey | null;
}

/** PATCH /finance/entries/:id. No clientRequestId. */
export type UpdateFinanceEntryBody = Partial<
  Omit<CreateFinanceEntryBody, 'clientRequestId'>
>;

export interface FinanceEntryRow {
  id: string;
  userId: string;
  kind: FinanceEntryKind;
  amountCents: number;
  category: string;
  note: string | null;
  date: IsoDateTime;
  recurring: boolean;
  frequency: FinanceFrequency | null;
  payDayRule: FinancePayDayRule | null;
  payDay: number | null;
  endDate: IsoDateTime | null;
  accountId: string | null;
  skipFirstOccurrences: number;
  paidInArrearsMonths: number;
  withheldCents: number | null;
  isOwed: boolean;
  debtorName: string | null;
  expectedDate: IsoDateTime | null;
  latePaymentRiskPct: number | null;
  /** Prisma Decimal: comes as TEXT ("4.5") or null. */
  interestRatePct: string | null;
  interestKind: FinanceInterestKind | null;
  receivedAt: IsoDateTime | null;
  clientRequestId: Uuid | null;
  createdAt: IsoDateTime;
}

export interface FinanceOccurrence {
  entryId: string;
  date: DateKey;
  kind: FinanceEntryKind;
  amountCents: number;
  category: string;
  note: string | null;
  accountId: string | null;
  frequency: FinanceFrequency | null;
  /** true = date after today (has not happened yet). */
  projected: boolean;
  /** NEW. WITHHELD_FIRST = already with the withholding deducted. */
  reason: OccurrenceReason;
}

export interface FinanceTotals {
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  leisureCents: number;
  expensesByCategory: Record<string, number>;
}

export interface CreateFinanceAccountBody extends IdempotentBody {
  name: string; // <= 60
  type: FinanceAccountType;
  /** Money sitting in the account (without holdings). Can be negative. */
  balanceCents?: number;
  /** null = settings currency. */
  currency?: string | null;
}

export interface FinanceAccountRow {
  id: string;
  userId: string;
  name: string;
  type: FinanceAccountType;
  balanceCents: number;
  currency: string | null;
  clientRequestId: Uuid | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** PATCH /finance/accounts/:id. No clientRequestId. */
export type UpdateFinanceAccountBody = Partial<
  Omit<CreateFinanceAccountBody, 'clientRequestId'>
>;

/** Send quantity OR investedCents (never both). */
export interface CreateFinanceHoldingBody extends IdempotentBody {
  /** /^[A-Z0-9.\-=^]{1,20}$/ after uppercasing (e.g. VWCE.DE, BTC-EUR). */
  symbol: string;
  name?: string; // empty = symbol
  accountId?: string | null;
  /** Texto decimal, ate 6 casas: "0.666152". */
  quantity?: string;
  /** quantity = investedCents / (priceCents ?? cotacao atual). */
  investedCents?: number;
  /** Manual price of one unit (settings currency). */
  priceCents?: number;
  /** Default: investedCents (or null). */
  costBasisCents?: number | null;
}

/** No symbol or clientRequestId. investedCents uses priceCents or the last stored price. */
export type UpdateFinanceHoldingBody = Partial<
  Omit<CreateFinanceHoldingBody, 'symbol' | 'clientRequestId'>
>;

export interface FinanceHoldingView {
  id: string;
  userId: string;
  accountId: string | null;
  symbol: string;
  name: string;
  /** "0.666152" (6 casas). */
  quantity: string;
  /** Price of a whole unit, in cents of priceCurrency. */
  lastPriceCents: number | null;
  /** null = settings currency (manual price). */
  priceCurrency: string | null;
  priceUpdatedAt: IsoDateTime | null;
  costBasisCents: number | null;
  clientRequestId: Uuid | null;
  valueCents: number | null;
  gainCents: number | null;
  gainPercent: number | null;
  /** = lastPriceCents: how much a whole unit costs. */
  fullSharePriceCents: number | null;
  /** quantity x 100 (0.666152 => 66.62). */
  percentOfFullShare: number;
  bucket: FinanceAccountType;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface FinanceBalances {
  currency: string;
  /** Accounts + holdings + legacy, only in the settings currency. */
  totalCents: number;
  cashCents: number;
  holdingsValueCents: number;
  /** All keys present (0 when empty). */
  byType: Record<Bucket, number>;
  otherCurrencies: Record<string, number>;
  investments: {
    valueCents: number;
    costBasisCents: number;
    gainCents: number;
  };
}

export interface FinanceProjection {
  /** Last day of the projected month. */
  untilDate: DateKey;
  balanceCents: number;
  remainingIncomeCents: number;
  remainingExpenseCents: number;
  projectedBalanceCents: number;
}

export interface CreateFinanceGoalBody extends IdempotentBody {
  kind: FinanceGoalKind;
  name: string; // 1..80
  targetCents: number; // 1..MAX
  savedCents?: number; // 0..MAX
  deadline?: DateKey | null;
  /** NEW. How much the person plans per month (0..MAX). null = uses the suggestion. */
  monthlyPlanCents?: number | null;
}

/** NEW: tudo editavel, incluindo kind e monthlyPlanCents (null limpa). */
export type UpdateFinanceGoalBody = Partial<
  Omit<CreateFinanceGoalBody, 'clientRequestId'>
>;

export interface FinanceGoalRow {
  id: string;
  userId: string;
  kind: FinanceGoalKind;
  name: string;
  targetCents: number;
  savedCents: number;
  deadline: IsoDateTime | null;
  monthlyPlanCents: number | null;
  clientRequestId: Uuid | null;
  createdAt: IsoDateTime;
}

export interface SurplusEstimate {
  /** Can be negative. */
  monthlyCents: number;
  source: SurplusSource; // HISTORY | RECURRING
  monthsOfData: number; // 0..3
  lowConfidence: boolean;
}

export interface FinanceGoalPlan {
  goalId: string;
  remainingCents: number;
  /** null = no due date; 0 = due today or past. */
  monthsLeft: number | null;
  requiredMonthlyCents: number | null;
  monthlyPlanCents: number | null;
  suggestedMonthlyCents: number;
  plannedMonthlyCents: number;
  planSource: GoalPlanSource; // USER | SUGGESTED
  projectedCompletionDate: DateKey | null;
  overdue: boolean;
  status: GoalPlanStatus; // ON_TRACK | AT_RISK | UNREALISTIC | NO_DEADLINE | DONE
}

export interface FinanceGoalPlanSummary {
  surplus: SurplusEstimate;
  availableMonthlyCents: number;
  totalRequiredMonthlyCents: number;
  totalPlannedMonthlyCents: number;
  /** totalRequired <= available. */
  allocationRealistic: boolean;
  /** totalPlanned (person's plans only) <= available. */
  planRealistic: boolean;
  shortfallCents: number;
  /** By urgency (due date), then those without one. */
  suggestedSplit: { goalId: string; suggestedMonthlyCents: number }[];
  overdueGoalIds: string[];
}

/** Money withheld by the employer and not yet returned. Outside the balance. */
export interface FinanceHeldByEmployer {
  totalCents: number;
  items: {
    entryId: string;
    note: string | null;
    withheldCents: number;
    /** Day of the first occurrence (when it was withheld). */
    since: DateKey;
    /** endDate of the rule; null = no return date. */
    releaseDate: DateKey | null;
  }[];
}

export interface FinanceOwedItem {
  entryId: string;
  debtorName: string | null;
  note: string | null;
  principalCents: number;
  /** Day of the loan (interest start). */
  since: DateKey;
  expectedDate: DateKey | null;
  /** Effective: rate without type = SIMPLE, no rate = NONE. */
  interestKind: FinanceInterestKind;
  interestRatePct: number | null;
  /** 0 when not written. */
  latePaymentRiskPct: number;
  /** Interest from since until today (continues after the due date). */
  interestToDateCents: number;
  valueTodayCents: number;
  /** principal + interest up to expectedDate (without due date = valueToday). */
  dueValueCents: number;
  /** dueValue x (1 - risco/100). */
  expectedValueCents: number;
  overdue: boolean;
  daysLate: number;
  /** Value if paid 30 days after the due date (or today, if already late). null without one. */
  lateScenario: { date: DateKey; valueCents: number } | null;
  /** Partial payments already received, most recent first. */
  payments: { id: string; amountCents: number; paidAt: DateKey }[];
  paidCents: number;
}

/**
 * POST /finance/entries/:id/payments { amountCents, paidAt } -> { remainingCents }.
 * Creates an INCOME entry on paidAt and lowers the debt principal.
 * Principal at 0 = the debt leaves the list.
 * - amountCents above the principal = 400 (for the value with interest use
 *   "mark as received", PATCH with receivedAt + amountCents).
 * - The debt changed between the read and the write (another tab, retry
 *   without key) = 409 "This debt changed, reload and try again."; nothing is
 *   created.
 * - Counts toward MAX_FINANCE_ENTRIES_PER_USER (400 at the cap; settling does
 *   not raise the count because the debt leaves).
 * - Optional Idempotency-Key header (uuid; no clientRequestId in the body):
 *   repeating the key within 24h returns the current { remainingCents } without
 *   paying again; after the 24h = 409. Do not retry with a new key after a
 *   409: the 409 here may be a changed debt, not a spent key.
 */

/** GET /finance/export. */
export interface FinanceExport {
  currency: string;
  /** NEW. true if entries or owedPayments were cut at the cap. */
  truncated: boolean;
  accounts: { id: string; name: string }[];
  entries: {
    id: string;
    kind: FinanceEntryKind;
    amountCents: number;
    category: string;
    note: string | null;
    date: DateKey;
    frequency: FinanceFrequency | null;
    accountId: string | null;
    isOwed: boolean;
    debtorName: string | null;
    receivedAt: DateKey | null;
  }[];
  /** Partial payments (the INCOME entry of each one is also in entries). */
  owedPayments: {
    id: string;
    entryId: string | null;
    debtorName: string | null;
    amountCents: number;
    paidAt: DateKey;
  }[];
}

/**
 * POST /finance/import. Rows of the export CSV (INCOME/EXPENSE only). No
 * debt fields: they go in as simple entries. accountName links to the
 * person's own account with the same name (case-insensitive), otherwise null.
 * Duplicate = same date, kind, category, amountCents and note as an entry
 * that already exists (counted as a multiset). Whatever exceeds the
 * MAX_FINANCE_ENTRIES_PER_USER cap goes to skipped. Invalid date = 400 for the batch.
 */
export interface ImportFinanceEntriesBody extends IdempotentBody {
  rows: {
    kind: FinanceEntryKind;
    amountCents: number;
    category: FinanceCategory;
    note?: string;
    date: DateKey;
    frequency?: FinanceFrequency | null;
    accountName?: string | null;
  }[];
}

export interface FinanceImportResult {
  imported: number;
  /** Duplicates plus the rows above the cap. */
  skipped: number;
}

/**
 * GET /finance/owed-payments -> FinanceOwedPaymentRow[]. Last 50
 * payments of the user (also of already settled debts), most recent
 * first. debtorName null = payment without a stored name.
 */
export interface FinanceOwedPaymentRow {
  id: string;
  debtorName: string | null;
  amountCents: number;
  paidAt: DateKey;
}

/**
 * DELETE /finance/owed-payments/:paymentId -> 200 FinanceOwedPaymentUndoResult.
 * Undoes a partial payment in a single transaction: deletes the payment,
 * deletes the INCOME entry it created and returns the value to the debt (or
 * restores the debt if that payment had settled it). Another person's or an
 * already undone payment = 404 without effects. Debt marked as received in the
 * meantime = 409.
 * - incomeEntryRemoved false: old payment (before the link) or entry
 *   deleted by hand; nothing is guessed by value/date.
 * - debtRestored false: the debt no longer exists and there is no copy to restore it.
 * - remainingCents: owed principal after undoing (null if there is no
 *   open debt).
 */
export interface FinanceOwedPaymentUndoResult {
  incomeEntryRemoved: boolean;
  debtRestored: boolean;
  remainingCents: number | null;
}

export interface FinanceOwed {
  /** Debts with receivedAt null, nearest due date first. */
  items: FinanceOwedItem[];
  /** Sum of valueTodayCents. */
  totalOwedCents: number;
  /** Sum of expectedValueCents. */
  totalRiskWeightedCents: number;
  overdueCount: number;
}

export interface FinanceSummary {
  month: string; // YYYY-MM
  settings: FinanceSettings;
  entries: FinanceEntryRow[];
  occurrences: FinanceOccurrence[];
  /** All occurrences of the month, including projected ones. */
  totals: FinanceTotals;
  /** Only those that already happened. */
  actualTotals: FinanceTotals;
  goals: FinanceGoalRow[];
  accounts: FinanceAccountRow[];
  holdings: FinanceHoldingView[];
  balances: FinanceBalances;
  /** Never includes debts still to be received. */
  projection: FinanceProjection;
  /** NEW. projection + expectedValueCents of debts with expectedDate <= untilDate (includes late ones). */
  projectionWithOwed: FinanceProjection & { owedRiskWeightedCents: number };
  /** NEW */
  owed: FinanceOwed;
  /** NEW */
  heldByEmployer: FinanceHeldByEmployer;
  /** NEW. Same order as `goals`. */
  goalPlans: FinanceGoalPlan[];
  /** NEW */
  goalPlanSummary: FinanceGoalPlanSummary;
}

export interface FinanceAnalyticsBucket {
  /** YYYY-MM or YYYY-MM-DD of the Monday. */
  key: string;
  /** Cortados a [from, to]. */
  start: DateKey;
  end: DateKey;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  projectedIncomeCents: number;
  projectedExpenseCents: number;
  expensesByCategory: Record<string, number>;
}

export interface FinanceSubscription {
  entryId: string;
  note: string | null;
  amountCents: number;
  frequency: FinanceFrequency;
  monthlyCostCents: number;
  nextDate: DateKey | null;
  endDate: DateKey | null;
  accountId: string | null;
}

export interface FinanceAnalytics {
  granularity: AnalyticsGranularity;
  from: DateKey;
  to: DateKey;
  currency: string;
  totals: { incomeCents: number; expenseCents: number; netCents: number };
  series: FinanceAnalyticsBucket[];
  topCategories: {
    category: string;
    expenseCents: number;
    sharePercent: number;
  }[];
  /** SUBSCRIPTIONS expenses that repeat and have not ended yet. */
  subscriptions: { items: FinanceSubscription[]; monthlyTotalCents: number };
  /** End of the CURRENT month (independent of from/to). */
  projection: FinanceProjection & { month: string };
}

export interface PriceRefreshResponse {
  updated: string[];
  failed: string[];
  holdings: FinanceHoldingView[];
}

/** Links of a deleted account (for Undo). */
export interface FinanceAccountLinks {
  entryIds: string[];
  holdingIds: string[];
}
