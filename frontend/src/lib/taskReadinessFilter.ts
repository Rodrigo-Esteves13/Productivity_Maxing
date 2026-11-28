import type { Task } from "../types/models";
import { hasFirmDate, isLocked } from "./taskReadiness";

// Values of the effort and readiness filters of the Dashboard ('' = no filter).
export const EFFORT_FILTER_NONE = "NONE";

export const READINESS_FILTERS = ["ready", "locked", "dateTbd"] as const;
export type ReadinessFilter = (typeof READINESS_FILTERS)[number];

type ReadinessFields = Pick<
  Task,
  "effort" | "isBlocked" | "availableFrom" | "dateCertainty"
>;

// locked  = locked by hand or not open yet (availableFrom in the future)
// dateTbd = date not set or surprise (only a guess)
// ready   = can be started (not locked) and with a real deadline
const READINESS_PREDICATES: Record<
  ReadinessFilter,
  (task: ReadinessFields, now: Date) => boolean
> = {
  ready: (task, now) => !isLocked(task, now) && hasFirmDate(task),
  locked: (task, now) => isLocked(task, now),
  dateTbd: (task) => !hasFirmDate(task),
};

/** Effort filter: '' = all, NONE = no effort set, otherwise exact match. */
export function matchesEffortFilter(
  task: Partial<Pick<Task, "effort">>,
  filter: string,
): boolean {
  if (!filter) return true;
  if (filter === EFFORT_FILTER_NONE) return !task.effort;
  return task.effort === filter;
}

/** Filter by locked / opens later / date not set. Unknown value = no filter. */
export function matchesReadinessFilter(
  task: ReadinessFields,
  filter: string,
  now: Date = new Date(),
): boolean {
  if (!filter) return true;
  const predicate = READINESS_PREDICATES[filter as ReadinessFilter];
  return predicate ? predicate(task, now) : true;
}
