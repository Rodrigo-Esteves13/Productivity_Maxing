// Money stored in cents (integers) and shown in the chosen currency.

export function formatMoney(cents: number, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/** "12,50" or "12.5" -> 1250. null if not a valid value (>= 0). */
export function parseMoneyInput(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

/** Cents to the value of a text field ("12.50"). */
export function centsToInput(cents: number | null): string {
  return cents === null ? '' : (cents / 100).toFixed(2);
}

/** YYYY-MM of the local month of `date`. */
export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [year, index] = month.split('-').map(Number);
  return monthKey(new Date(year, index - 1 + delta, 1));
}

// Quantity of a position: decimal text, up to 12 integer digits and 6 decimals (same as backend).
const QUANTITY_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;
const QUANTITY_MAX_DECIMALS = 6;
const PERCENT_MAX_DECIMALS = 1;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 1440;

/** "0,666152" or "0.5" -> "0.666152" / "0.5". null if invalid or zero. */
export function parseQuantity(value: string): string | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  return QUANTITY_PATTERN.test(normalized) && Number(normalized) > 0 ? normalized : null;
}

/** Quantity for display, in the person's language (no extra zeros). */
export function formatQuantity(quantity: string, locale?: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: QUANTITY_MAX_DECIMALS }).format(Number(quantity));
}

/** 66.6152 -> "66.6 %" (value already a percentage, not a fraction). */
export function formatPercent(percent: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: PERCENT_MAX_DECIMALS }).format(percent / 100);
}

/** "5 minutes ago" from an ISO timestamp. */
export function formatRelativeTime(iso: string, locale?: string, now: number = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / MS_PER_MINUTE);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const abs = Math.abs(minutes);
  if (abs < MINUTES_PER_HOUR) return rtf.format(minutes, 'minute');
  if (abs < MINUTES_PER_DAY) return rtf.format(Math.round(minutes / MINUTES_PER_HOUR), 'hour');
  return rtf.format(Math.round(minutes / MINUTES_PER_DAY), 'day');
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD range of the last `months` months up to the end of the month of `now` (inclusive). */
export function monthsRange(months: number, now: Date = new Date()): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const key = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return { from: key(start), to: key(end) };
}

/** Short label of a chart bucket: "set 2026" (month) or "7 set" (week). */
export function formatBucketLabel(key: string, granularity: 'week' | 'month', locale?: string): string {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day ?? 1);
  return granularity === 'month'
    ? date.toLocaleDateString(locale, { month: 'short', year: '2-digit' })
    : date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}
