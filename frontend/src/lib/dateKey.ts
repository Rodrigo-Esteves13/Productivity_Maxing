// "YYYY-MM-DD" day keys. Before there was a copy of
// toISOString().slice(0, 10) in eleven files, with two spellings.
//
// Single rule for "today" (F-09). There are three functions and each has one use:
//
// 1. todayKey(): the calendar day the person sees on their clock (browser
//    zone). It is the "today" of the whole UI: default date of forms, "Today"
//    in rescheduling, "today/overdue/upcoming" task status, timetable.
//    Same as toDateKey(todayUtcAnchored()) (lib/weekDates.ts).
// 2. lisbonTodayKey(): the calendar day in Lisbon. Only for data the
//    backend stores per Lisbon day (getLisbonNow / toLisbonDateKey in
//    backend/src/common/date-key.util.ts): medication, mood, daily study
//    totals. Using the local day here wrote on the wrong day between 00:00 and
//    01:00 Lisbon time in summer (D-05).
// 3. toDateKey(date): cuts the date in UTC. Only for instants already
//    anchored at midnight UTC (tasks without time, timetable days, dates
//    created with Date.UTC). Never for "now".
//
// For the local day of any instant (for example a task with a time),
// use toLocalDateKey(date).

/** Time zone the backend uses for the medication, mood and study "day". */
export const APP_TIME_ZONE = 'Europe/Lisbon';

/** "YYYY-MM-DD" (UTC) of a date. See rule 3 above. */
export function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" of the local calendar day (browser zone) of an instant. */
export function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Key of today in the browser zone. See rule 1 above. */
export function todayKey(now: Date = new Date()): string {
  return toLocalDateKey(now);
}

// en-CA formats as "YYYY-MM-DD". Created once (Intl is expensive to build).
const lisbonDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** "YYYY-MM-DD" of the Lisbon calendar day of an instant (same as the backend). */
export function toLisbonDateKey(date: Date): string {
  return lisbonDayFormatter.format(date);
}

/** Key of today in Lisbon. See rule 2 above. */
export function lisbonTodayKey(now: Date = new Date()): string {
  return toLisbonDateKey(now);
}

/**
 * Tasks without a time (the form only has a date) are stored at midnight
 * UTC of that day. True if the instant is exactly that midnight.
 */
export function isUtcMidnight(date: Date): boolean {
  return (
    date.getUTCHours() === 0 &&
    date.getUTCMinutes() === 0 &&
    date.getUTCSeconds() === 0 &&
    date.getUTCMilliseconds() === 0
  );
}

/**
 * Calendar day of a task: the stored day (UTC) if it has no time, the local
 * day of the instant if it has a time. Comparable with todayKey().
 */
export function taskDayKey(date: Date): string {
  return isUtcMidnight(date) ? toDateKey(date) : toLocalDateKey(date);
}
