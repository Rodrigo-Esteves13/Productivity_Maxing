import {
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
} from '../common/time.constants';

// Finance tab limits. Values in cents.
// Ceiling of a Postgres Int column (int4). Values above broke the
// write with 500 ("integer out of range").
export const MAX_DB_INT = 2_147_483_647;
export const MAX_AMOUNT_CENTS = 2_000_000_000; // 20 milhoes, cabe num Int
export const MAX_FINANCE_ENTRIES_PER_USER = 5000;
export const MAX_FINANCE_GOALS_PER_USER = 100;
export const MAX_FINANCE_ACCOUNTS_PER_USER = 50;
export const MAX_FINANCE_HOLDINGS_PER_USER = 100;
export const FINANCE_WRITES_PER_MINUTE = 60;
// Delete several transactions at once (and Undo). The Undo body has to
// fit within the Express JSON limit (100 kB).
export const MAX_FINANCE_BULK_ENTRIES = 100;
export const MAX_RESTORE_PAYMENT_LINKS = 200;
// Ids relinked per request when undoing an account deletion; the frontend splits
// larger lists and repeats the request with the same key.
export const MAX_FINANCE_RELINK_IDS = 1000;
// Undoing a batch does several writes per transaction: more than the default 5 s
// of Prisma interactive transactions.
export const FINANCE_RESTORE_TX_TIMEOUT_MS = 30_000;
export const FINANCE_EXPORT_PER_MINUTE = 10;
// CSV import (POST /finance/import). The JSON body has the Express 100kb
// cap, so the frontend splits the file into batches (by rows and by
// bytes); with the per person entry cap few requests are enough.
export const MAX_FINANCE_IMPORT_ROWS = 1000;
export const FINANCE_IMPORT_PER_MINUTE = 10;
export const FINANCE_NOTE_MAX_LENGTH = 120;
export const FINANCE_GOAL_NAME_MAX_LENGTH = 80;
export const FINANCE_ACCOUNT_NAME_MAX_LENGTH = 60;
export const FINANCE_HOLDING_NAME_MAX_LENGTH = 80;

// "YYYY-MM" month (01 to 12) of the monthly summary.
export const FINANCE_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

// Fixed categories (the frontend translates). LEISURE counts toward the leisure limit.
export const FINANCE_CATEGORIES = [
  'SALARY',
  'ALLOWANCE',
  'SCHOLARSHIP',
  'HOUSING',
  'FOOD',
  'GROCERIES',
  'CAFE',
  'DINING',
  'SHOPPING',
  'TRANSPORT',
  'EDUCATION',
  'HEALTH',
  'SUBSCRIPTIONS',
  'LEISURE',
  'SAVINGS',
  'INVESTING',
  'CRYPTO',
  'OTHER',
] as const;
export type FinanceCategory = (typeof FINANCE_CATEGORIES)[number];
export const LEISURE_CATEGORY: FinanceCategory = 'LEISURE';
export const SUBSCRIPTIONS_CATEGORY: FinanceCategory = 'SUBSCRIPTIONS';

// Monthly budget push notification (budget-alert-reminders.service.ts): percentage
// of the limit spent in the month (Lisbon) from which it warns, once each.
export const BUDGET_ALERT_WARN_PCT = 80;
export const BUDGET_ALERT_OVER_PCT = 100;

// Accepted currencies (ISO 4217); only changes how the frontend displays them.
export const FINANCE_CURRENCIES = [
  'EUR',
  'USD',
  'GBP',
  'BRL',
  'CHF',
  'JPY',
  'CNY',
  'KRW',
] as const;
export const DEFAULT_FINANCE_CURRENCY = 'EUR';

// The old balance (FinanceSettings.balanceCents) moves to this account on the
// first GET /finance of whoever has no accounts yet.
export const LEGACY_ACCOUNT_NAME = 'Main account';
// Bucket of the old balance that has not gone to any account yet.
export const UNASSIGNED_BUCKET = 'UNASSIGNED';

// FIXED_DAY rule: day of the month (clipped to the last day when the month is short).
export const MIN_PAY_DAY = 1;
export const MAX_PAY_DAY = 31;

// Income rules (salary). Caps so as not to generate huge windows.
export const MAX_SKIP_OCCURRENCES = 60;
export const MAX_PAID_IN_ARREARS_MONTHS = 3;
// Why an occurrence has that value (employer withholding).
export const OCCURRENCE_REASONS = {
  REGULAR: 'REGULAR',
  WITHHELD_FIRST: 'WITHHELD_FIRST',
  WITHHELD_RELEASE: 'WITHHELD_RELEASE',
} as const;
export type OccurrenceReason =
  (typeof OCCURRENCE_REASONS)[keyof typeof OCCURRENCE_REASONS];

// "Devem-me dinheiro" (finance-owed.util.ts). Percentagens 0-100.
export const FINANCE_DEBTOR_NAME_MAX_LENGTH = 80;
export const MAX_LATE_RISK_PCT = 100;
export const MAX_INTEREST_RATE_PCT = 100;
export const INTEREST_RATE_DECIMALS = 3;
// Simple interest: 365 day basis (no leap years).
export const DAYS_PER_YEAR = 365;
// "Pays late" scenario: value if paid this many days after the due date.
export const OWED_LATE_SCENARIO_DAYS = 30;
// History of received payments (GET /finance/owed-payments).
export const OWED_PAYMENTS_HISTORY_LIMIT = 50;
// Version of the FinanceOwedPayment.settledDebt format (finance-owed-undo.util.ts).
// Another version is not read: the undo does not restore the debt.
export const SETTLED_DEBT_SNAPSHOT_VERSION = 1;

// POST idempotency: same user + same key within the window returns the
// already created row. Outside the window the used key gives 409.
export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const IDEMPOTENCY_WINDOW_MS = 24 * MS_PER_HOUR;

// Goal plans (finance-goal-plan.util.ts). Arithmetic only.
// Full months (before the current month) used for the surplus average.
export const GOAL_PLAN_HISTORY_MONTHS = 3;
// Fewer months with data than this: uses the repeating rules and sets
// lowConfidence.
export const MIN_SURPLUS_HISTORY_MONTHS = 2;
// Expenses in these categories are money set aside (goes to goals),
// so they do not reduce the surplus.
export const GOAL_CONTRIBUTION_CATEGORIES: readonly FinanceCategory[] = [
  'SAVINGS',
  'INVESTING',
  'CRYPTO',
];
export const GOAL_PLAN_STATUSES = {
  ON_TRACK: 'ON_TRACK',
  AT_RISK: 'AT_RISK',
  UNREALISTIC: 'UNREALISTIC',
  NO_DEADLINE: 'NO_DEADLINE',
  DONE: 'DONE',
} as const;
export type GoalPlanStatus =
  (typeof GOAL_PLAN_STATUSES)[keyof typeof GOAL_PLAN_STATUSES];
export const SURPLUS_SOURCES = {
  HISTORY: 'HISTORY',
  RECURRING: 'RECURRING',
} as const;
export type SurplusSource =
  (typeof SURPLUS_SOURCES)[keyof typeof SURPLUS_SOURCES];
export const GOAL_PLAN_SOURCES = {
  USER: 'USER',
  SUGGESTED: 'SUGGESTED',
} as const;
export type GoalPlanSource =
  (typeof GOAL_PLAN_SOURCES)[keyof typeof GOAL_PLAN_SOURCES];

// Equivalent monthly cost of a weekly/yearly subscription.
export const WEEKS_PER_YEAR = 52;
export const MONTHS_PER_YEAR = 12;

// Analytics
export const ANALYTICS_GRANULARITIES = ['week', 'month'] as const;
export type AnalyticsGranularity = (typeof ANALYTICS_GRANULARITIES)[number];
export const DEFAULT_ANALYTICS_GRANULARITY: AnalyticsGranularity = 'month';
// Without from/to: the last N months up to the end of the current month.
export const DEFAULT_ANALYTICS_MONTHS = 6;
export const MAX_ANALYTICS_RANGE_DAYS = 731;
export const ANALYTICS_TOP_CATEGORIES = 5;
// Cap on occurrences materialized per rule in one request (a weekly rule
// over 2 years gives ~105).
export const MAX_OCCURRENCES_PER_RULE = 400;

// Holdings
// Quantity as decimal text (up to 12 integer digits and 6 decimals), no floats.
export const QUANTITY_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;
export const QUANTITY_DECIMALS = 6;
export const PERCENT_DECIMALS = 2;
export const PERCENT_SCALE = 100;
export const CENTS_PER_UNIT = 100;
// Symbol accepted by the quote provider. Restricted so there is no
// injection into the URL path.
// At least one letter/digit: ".." alone would become a relative path
// segment in the URL.
export const QUOTE_SYMBOL_PATTERN = /^(?=.*[A-Z0-9])[A-Z0-9.\-=^]{1,20}$/;
export const QUOTE_SYMBOL_MAX_LENGTH = 20;
// Yahoo convention for crypto: BASE-CURRENCY (BTC-EUR). Without a linked
// account, these holdings count in the CRYPTO bucket; the others in INVESTMENT.
export const CRYPTO_SYMBOL_PATTERN = /^[A-Z0-9]{2,10}-[A-Z]{3}$/;

// Quote provider: a single fixed host (no SSRF).
export const QUOTE_PROVIDER_BASE_URL =
  'https://query1.finance.yahoo.com/v8/finance/chart/';
export const QUOTE_TIMEOUT_MS = 8 * MS_PER_SECOND;
export const QUOTE_USER_AGENT = 'Mozilla/5.0 (compatible; PmaxingQuotes/1.0)';
export const QUOTE_CONCURRENCY = 4;
// Cap on distinct symbols per cron run.
export const MAX_SYMBOLS_PER_PRICE_RUN = 500;
// A symbol is not requested again from the provider before this (manual refresh).
export const QUOTE_MIN_REFRESH_MS = 5 * MS_PER_MINUTE;
export const FINANCE_REFRESH_PER_MINUTE = 5;
// Subunit currencies on Yahoo (GBp = pence): divisor to the base currency.
export const QUOTE_MINOR_UNIT_CURRENCIES: Record<
  string,
  { currency: string; divisor: number }
> = {
  GBp: { currency: 'GBP', divisor: 100 },
  GBX: { currency: 'GBP', divisor: 100 },
  ZAc: { currency: 'ZAR', divisor: 100 },
  ILA: { currency: 'ILS', divisor: 100 },
};
