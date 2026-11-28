import type { Task } from '../types/models';

// Balance between task types (academic, habits, projects...): how much of
// what you did or had to do in the last days goes to each type.
// Pure and offline.
export const BALANCE_WINDOW_DAYS = 30;
export const MIN_BALANCE_TASKS = 6;
// Only types with at least this share are listed; the rest goes into "others".
const PERCENT = 100;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface BalanceShare {
  type: string;
  count: number;
  percent: number;
}

export interface TypeBalance {
  total: number;
  shares: BalanceShare[];
}

/** Tasks with a deadline (or completed) in the window; archived and untyped ones are left out. */
export function computeTypeBalance(tasks: readonly Task[], now: Date = new Date()): TypeBalance | null {
  const from = now.getTime() - BALANCE_WINDOW_DAYS * MS_PER_DAY;
  const counts = new Map<string, number>();
  let total = 0;
  for (const task of tasks) {
    if (!task.type) continue;
    const reference = task.completedAt ?? task.date;
    const at = new Date(reference).getTime();
    if (Number.isNaN(at) || at < from || at > now.getTime() + BALANCE_WINDOW_DAYS * MS_PER_DAY) continue;
    counts.set(task.type, (counts.get(task.type) ?? 0) + 1);
    total += 1;
  }
  if (total < MIN_BALANCE_TASKS) return null;
  const shares = [...counts.entries()]
    .map(([type, count]) => ({ type, count, percent: Math.round((count / total) * PERCENT) }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
  return { total, shares };
}
