// Load redistribution suggestion: within the coming days, the day with fewer
// pending tasks than the chosen day. Pure, no network.
export const LIGHTER_DAY_SPAN = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function addDays(key: string, days: number): string {
  return new Date(new Date(`${key}T00:00:00Z`).getTime() + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Day among the next LIGHTER_DAY_SPAN days (after `date`) with strictly
 * fewer tasks than `date`; a tie is resolved by the earliest. null if none
 * is lighter.
 */
export function suggestLighterDay(date: string, countsByDay: ReadonlyMap<string, number>): string | null {
  const current = countsByDay.get(date) ?? 0;
  let best: { key: string; count: number } | null = null;
  for (let offset = 1; offset <= LIGHTER_DAY_SPAN; offset++) {
    const key = addDays(date, offset);
    const count = countsByDay.get(key) ?? 0;
    if (count < current && (best === null || count < best.count)) best = { key, count };
  }
  return best?.key ?? null;
}
