import { translateNow } from '../i18n/translate';

// Joins the date + times of the form fields into a [start, end] window in
// ISO, with the same rules the server applies (validateSessionWindow in the
// backend): end after start, not in the future, at most 16 hours. Raising the
// error here saves a request and a less clear message.

export const MAX_SESSION_HOURS = 16;

export type SessionWindowResult =
  | { ok: true; startedAt: string; endedAt: string }
  | { ok: false; error: string };

// `new Date('YYYY-MM-DDTHH:mm')` reads the date in the LOCAL time of the writer.
function parseLocal(date: string, time: string): Date | null {
  if (!date || !time) return null;
  const parsed = new Date(`${date}T${time}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function buildSessionWindow(date: string, startTime: string, endTime: string, now: Date): SessionWindowResult {
  const start = parseLocal(date, startTime);
  const end = parseLocal(date, endTime);
  if (!start || !end) return { ok: false, error: translateNow('session.err.fillTimes') };
  if (end.getTime() <= start.getTime()) return { ok: false, error: translateNow('session.err.endAfterStart') };
  if (end.getTime() > now.getTime()) return { ok: false, error: translateNow('session.err.future') };
  if ((end.getTime() - start.getTime()) / 3_600_000 > MAX_SESSION_HOURS) {
    return { ok: false, error: `A session cannot be longer than ${MAX_SESSION_HOURS} hours.` };
  }
  return { ok: true, startedAt: start.toISOString(), endedAt: end.toISOString() };
}

/** Local parts (date and time) of an ISO instant, in the format of <input type=date/time>. */
export function toLocalParts(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}
