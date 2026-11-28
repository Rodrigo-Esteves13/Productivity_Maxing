// Fixed days off of a location (Commitment.daysOff): weekdays on which one
// never works there. Pure and shared by the shifts service, week copying
// and the tests.

// 0=Sunday..6=Saturday (same convention as getUTCDay()).
export function isDayOff(
  daysOff: readonly number[] | null | undefined,
  weekday: number | null,
): boolean {
  return weekday !== null && !!daysOff && daysOff.includes(weekday);
}
