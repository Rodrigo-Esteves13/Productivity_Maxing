import { MS_PER_DAY } from '../common/time.constants';
import { MINUTES_PER_DAY } from './study-plan.constants';

// Pure planning logic: no Prisma, no clock, no I/O.
// StudyPlanService handles loading the data and passes it already prepared,
// which also makes this testable without a database.

export interface Interval {
  start: number; // minutes since midnight
  end: number;
}

export interface SchedulerDay {
  key: string; // YYYY-MM-DD, ascending order in the array
  dayOfWeek: number; // 0=Sun..6=Sat
  classMinutes: number;
  workMinutes: number;
  freeSlots: Interval[];
}

export interface SchedulerTask {
  taskId: string;
  areaId: string;
  deadlineKey: string;
  // First day on which the task can be studied (not open yet). Absent
  // = already available. Nothing is ever planned before this.
  firstUsableKey?: string;
  weightPercentage: number | null;
  difficultyRank: number;
  neededMinutes: number;
  // Test/exam/presentation: the date is the event, so the last study
  // day is the previous one (studying ON the exam day does not count).
  isEvent: boolean;
}

// "Active" course that deserves consolidation study even with no deadline in
// sight (see planReviewBlocks).
export interface ReviewCourse {
  areaId: string;
  // There is an assessment (weighted or event) in the coming weeks.
  hasNearGradedDeadline: boolean;
  // Days since you last studied this course (null = no recent
  // record). Counts sessions and task blocks of the course.
  daysSinceStudied: number | null;
}

export interface SchedulerConfig {
  dailyLimitMinutes: number;
  overtimeExtraMinutes: number;
  minBlockMinutes: number;
  // Consolidation study (light review) for active courses.
  reviewBlockMinutes?: number;
  reviewBlockMinutesNearDeadline?: number;
  reviewMaxPerDay?: number;
  reviewDailyCapMinutes?: number;
}

export type SlotScorer = (dayOfWeek: number, slot: Interval) => number;

export interface SchedulerBlock {
  date: string;
  startMinutes: number;
  endMinutes: number;
  // null in review blocks (kind 'review'): they belong to a course.
  taskId: string | null;
  areaId: string;
  kind: 'task' | 'review';
  isOvertime: boolean;
}

export interface SchedulerTaskResult {
  plannedMinutes: number;
  overtimeMinutes: number;
  shortfallMinutes: number;
}

export interface SchedulerDayResult {
  date: string;
  studyMinutes: number;
  // Part of studyMinutes that is consolidation review.
  reviewMinutes: number;
  overtimeMinutes: number;
  freeMinutes: number;
}

export interface SchedulerOutput {
  blocks: SchedulerBlock[];
  byTask: Map<string, SchedulerTaskResult>;
  byDay: SchedulerDayResult[];
}

interface DayState {
  day: SchedulerDay;
  slots: Interval[]; // mutable copies: consumed as things get scheduled
  usedMinutes: number;
  overtimeMinutes: number;
  reviewMinutes: number;
}

// Two passes instead of an if: first everything that fits in the daily
// limit; only then is the overtime margin opened for what is left.
const PASS_CAPACITY: ((config: SchedulerConfig) => number)[] = [
  (config) => config.dailyLimitMinutes,
  (config) => config.dailyLimitMinutes + config.overtimeExtraMinutes,
];

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((i) => i.end > i.start)
    .sort((a, b) => a.start - b.start);

  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

export function complement(busy: Interval[], total: number): Interval[] {
  const free: Interval[] = [];
  let cursor = 0;
  for (const interval of busy) {
    if (interval.start > cursor) {
      free.push({ start: cursor, end: interval.start });
    }
    cursor = Math.max(cursor, interval.end);
  }
  if (cursor < total) free.push({ start: cursor, end: total });
  return free;
}

/**
 * Free slots of a day. `busy` already has the travel/preparation buffers
 * applied to each side (classes and shifts have different buffers, so
 * the caller expands them). Sleep hours may cross
 * midnight (e.g. 23:00-07:00).
 */
export function buildFreeSlots(
  busy: Interval[],
  quietStart: number | null,
  quietEnd: number | null,
  minMinute: number,
): Interval[] {
  const blocked: Interval[] = [...busy];

  if (quietStart !== null && quietEnd !== null) {
    if (quietStart < quietEnd) {
      blocked.push({ start: quietStart, end: quietEnd });
    } else {
      blocked.push({ start: 0, end: quietEnd });
      blocked.push({ start: quietStart, end: MINUTES_PER_DAY });
    }
  }

  // Never suggest in the past of today.
  if (minMinute > 0) blocked.push({ start: 0, end: minMinute });

  return complement(mergeIntervals(blocked), MINUTES_PER_DAY);
}

function compareUrgency(a: SchedulerTask, b: SchedulerTask): number {
  if (a.deadlineKey !== b.deadlineKey) {
    return a.deadlineKey < b.deadlineKey ? -1 : 1;
  }
  const weightDiff = (b.weightPercentage ?? -1) - (a.weightPercentage ?? -1);
  if (weightDiff !== 0) return weightDiff;
  return b.difficultyRank - a.difficultyRank;
}

function sumSlots(slots: Interval[]): number {
  return slots.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0);
}

// 1 = the last day weighs twice the first.
const DEADLINE_RAMP = 1;

function dayDiff(laterKey: string, earlierKey: string): number {
  return Math.round(
    (Date.parse(laterKey) - Date.parse(earlierKey)) / MS_PER_DAY,
  );
}

function shiftKey(key: string, days: number): string {
  return new Date(Date.parse(key) + days * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

// State shared by the planning steps.
interface PlanContext {
  states: DayState[];
  config: SchedulerConfig;
  scoreSlot: SlotScorer;
  blocks: SchedulerBlock[];
}

/**
 * Places up to `target` minutes on a day, in the best free slots (heatmap
 * first, ties broken by the earliest), without exceeding `capacity` study
 * minutes on that day. Returns how much was actually placed. Each block consumes the
 * slot so nothing overlaps it.
 */
function placeMinutes(
  ctx: PlanContext,
  state: DayState,
  target: number,
  capacity: number,
  meta: { taskId: string | null; areaId: string; kind: 'task' | 'review' },
  minBlock: number,
): { placed: number; overtime: number } {
  let placed = 0;
  let overtime = 0;

  const ranked = [...state.slots].sort(
    (a, b) =>
      ctx.scoreSlot(state.day.dayOfWeek, b) -
        ctx.scoreSlot(state.day.dayOfWeek, a) || a.start - b.start,
  );

  for (const slot of ranked) {
    const stillNeeded = target - placed;
    if (stillNeeded <= 0) break;

    const budget = capacity - state.usedMinutes;
    const available = Math.min(slot.end - slot.start, stillNeeded, budget);
    if (available < Math.min(minBlock, stillNeeded)) continue;

    const overBefore = Math.max(
      0,
      state.usedMinutes - ctx.config.dailyLimitMinutes,
    );
    state.usedMinutes += available;
    const overAdded =
      Math.max(0, state.usedMinutes - ctx.config.dailyLimitMinutes) -
      overBefore;

    ctx.blocks.push({
      date: state.day.key,
      startMinutes: slot.start,
      endMinutes: slot.start + available,
      taskId: meta.taskId,
      areaId: meta.areaId,
      kind: meta.kind,
      isOvertime: overAdded > 0,
    });

    slot.start += available;
    state.overtimeMinutes += overAdded;
    if (meta.kind === 'review') state.reviewMinutes += available;
    placed += available;
    overtime += overAdded;
  }
  return { placed, overtime };
}

/**
 * Planning in 4 steps (all over the `days` horizon, typically 4
 * weeks; farther deadlines also enter the pace):
 *
 * 1. PACE - each task spreads what is left over the days until the deadline, more on
 *    days with more free time and less on busy ones, instead of spending it all
 *    right away or only at the end. Studying little and often consolidates better than
 *    a marathon, and keeps the pace even when the deadline is still far.
 *    Slices that are too small become one session every few days (spacing).
 * 2. RECOVERY - what the pace could not fit (full days) fills the
 *    first free days, within the daily limit.
 * 3. OVERTIME - the rest, above the daily limit, marked as overtime.
 * 4. CONSOLIDATION - active courses without recent study get light review
 *    sessions on days with slack, even without nearby deadlines.
 *
 * Tasks whose deadline falls after the horizon only enter the pace (step 1); they
 * are not recovered and do not count as lack of time.
 */
export function planStudyBlocks(
  days: SchedulerDay[],
  tasks: SchedulerTask[],
  config: SchedulerConfig,
  scoreSlot: SlotScorer,
  reviewCourses: ReviewCourse[] = [],
): SchedulerOutput {
  const states: DayState[] = days.map((day) => ({
    day,
    slots: day.freeSlots.map((s) => ({ ...s })),
    usedMinutes: 0,
    overtimeMinutes: 0,
    reviewMinutes: 0,
  }));
  const blocks: SchedulerBlock[] = [];
  const ctx: PlanContext = { states, config, scoreSlot, blocks };

  const sortedTasks = [...tasks].sort(compareUrgency);
  const remaining = new Map(
    sortedTasks.map((t) => [t.taskId, t.neededMinutes]),
  );
  const byTask = new Map<string, SchedulerTaskResult>(
    sortedTasks.map((t) => [
      t.taskId,
      { plannedMinutes: 0, overtimeMinutes: 0, shortfallMinutes: 0 },
    ]),
  );

  const firstKey = days[0]?.key ?? '';
  const lastKey = days[days.length - 1]?.key ?? '';

  // Last study day of each task (index in the day list; may be
  // beyond the horizon) and whether it falls outside the horizon.
  const lastUsableKey = new Map<string, string>();
  const lastUsableIndex = new Map<string, number>();
  // First study day (task not open yet); 0 = today.
  const firstUsableKeyOf = new Map<string, string>();
  const firstUsableIndex = new Map<string, number>();
  const beyondHorizon = new Set<string>();
  for (const task of sortedTasks) {
    let key = task.deadlineKey;
    if (task.isEvent && key > firstKey) key = shiftKey(key, -1);
    // An overdue task still needs time: today is used.
    if (key < firstKey) key = firstKey;
    // Opens after the computed deadline: study at least on the day it opens.
    const opensKey =
      task.firstUsableKey && task.firstUsableKey > firstKey
        ? task.firstUsableKey
        : firstKey;
    if (opensKey > key) key = opensKey;
    lastUsableKey.set(task.taskId, key);
    lastUsableIndex.set(task.taskId, dayDiff(key, firstKey));
    firstUsableKeyOf.set(task.taskId, opensKey);
    firstUsableIndex.set(task.taskId, dayDiff(opensKey, firstKey));
    if (key > lastKey) beyondHorizon.add(task.taskId);
  }

  // "Normal" daily capacity (no overtime) of each day, and the average, used
  // for days beyond the horizon that are not known yet.
  const dailyCapacity = days.map((d) =>
    Math.min(sumSlots(d.freeSlots), config.dailyLimitMinutes),
  );
  const averageCapacity = Math.max(
    60,
    dailyCapacity.length > 0
      ? dailyCapacity.reduce((a, b) => a + b, 0) / dailyCapacity.length
      : 0,
  );

  // Study weight of day j for a task with last day `lastIndex`: the
  // capacity of the day, with a gradual increase up to the deadline (healthy
  // studying tightens the pace near the assessment, the last day weighs
  // twice the first). Days outside the horizon count with the average capacity.
  const dayWeight = (j: number, lastIndex: number): number => {
    const capacity =
      j < dailyCapacity.length ? dailyCapacity[j] : averageCapacity;
    const progress = lastIndex <= 0 ? 1 : j / lastIndex;
    return capacity * (1 + DEADLINE_RAMP * progress);
  };
  const weightUntil = (fromIndex: number, lastIndex: number): number => {
    let total = 0;
    for (let j = fromIndex; j <= lastIndex; j++)
      total += dayWeight(j, lastIndex);
    return total;
  };

  const record = (taskId: string, placed: number, overtime: number) => {
    remaining.set(taskId, (remaining.get(taskId) ?? 0) - placed);
    const result = byTask.get(taskId);
    if (result) {
      result.plannedMinutes += placed;
      result.overtimeMinutes += overtime;
    }
  };

  // ---- 1. RITMO ---------------------------------------------------------
  const lastPlacedIndex = new Map<string, number>();
  for (let i = 0; i < states.length; i++) {
    const state = states[i];
    for (const task of sortedTasks) {
      const lastIndex = lastUsableIndex.get(task.taskId) ?? 0;
      if (i > lastIndex) continue;
      if (i < (firstUsableIndex.get(task.taskId) ?? 0)) continue;
      const needed = remaining.get(task.taskId) ?? 0;
      if (needed <= 0) continue;

      let target: number;
      if (i === lastIndex) {
        target = needed; // last day: what is left
      } else {
        const totalWeight = weightUntil(i, lastIndex);
        const share =
          totalWeight > 0 ? dayWeight(i, lastIndex) / totalWeight : 0;
        target = Math.ceil(needed * share);
      }
      if (target <= 0) continue;

      // Slice too small for a session: space it out (one minimum block
      // session every few days, instead of crumbs every day).
      if (target < config.minBlockMinutes && needed > target) {
        const gap = Math.min(7, Math.ceil(config.minBlockMinutes / target));
        const last = lastPlacedIndex.get(task.taskId);
        if (last !== undefined && i - last < gap) continue;
        target = Math.min(needed, config.minBlockMinutes);
      }
      target = Math.min(target, needed);

      const { placed } = placeMinutes(
        ctx,
        state,
        target,
        config.dailyLimitMinutes,
        { taskId: task.taskId, areaId: task.areaId, kind: 'task' },
        config.minBlockMinutes,
      );
      if (placed > 0) {
        lastPlacedIndex.set(task.taskId, i);
        record(task.taskId, placed, 0);
      }
    }
  }

  // -- 2. RECOVERY and 3. OVERTIME -------------------------------------
  for (const capacityFor of PASS_CAPACITY) {
    const capacity = capacityFor(config);

    for (const task of sortedTasks) {
      // Deadlines beyond the horizon only follow the pace.
      if (beyondHorizon.has(task.taskId)) continue;
      const lastUsable = lastUsableKey.get(task.taskId) ?? firstKey;
      const firstUsable = firstUsableKeyOf.get(task.taskId) ?? firstKey;

      for (const state of states) {
        if (state.day.key > lastUsable) break;
        if (state.day.key < firstUsable) continue;
        const needed = remaining.get(task.taskId) ?? 0;
        if (needed <= 0) break;

        const { placed, overtime } = placeMinutes(
          ctx,
          state,
          needed,
          capacity,
          { taskId: task.taskId, areaId: task.areaId, kind: 'task' },
          config.minBlockMinutes,
        );
        if (placed > 0) record(task.taskId, placed, overtime);
      }
    }
  }

  // -- 4. CONSOLIDATION -------------------------------------------------
  planReviewBlocks(ctx, tasks, reviewCourses);

  for (const task of sortedTasks) {
    const result = byTask.get(task.taskId);
    if (!result) continue;
    // Beyond the horizon there is no "shortfall": there are still days to study.
    result.shortfallMinutes = beyondHorizon.has(task.taskId)
      ? 0
      : Math.max(0, remaining.get(task.taskId) ?? 0);
  }

  blocks.sort((a, b) =>
    a.date === b.date
      ? a.startMinutes - b.startMinutes
      : a.date < b.date
        ? -1
        : 1,
  );

  return {
    blocks,
    byTask,
    byDay: states.map((s) => ({
      date: s.day.key,
      studyMinutes: s.usedMinutes,
      reviewMinutes: s.reviewMinutes,
      overtimeMinutes: s.overtimeMinutes,
      freeMinutes: sumSlots(s.slots),
    })),
  };
}

const DEFAULT_REVIEW_MINUTES = 30;
const DEFAULT_REVIEW_MINUTES_NEAR = 45;
const DEFAULT_REVIEW_MAX_PER_DAY = 2;
const DEFAULT_REVIEW_DAILY_CAP = 90;
// Days without touching the course before suggesting a new review: more often
// when an assessment is in sight (~3x/week), otherwise ~2x/week.
const REVIEW_GAP_DAYS_NEAR = 2;
const REVIEW_GAP_DAYS = 3;
// Reviews only use the leftover time: they never push the day into overtime and
// always leave this slack free.
const REVIEW_KEEP_FREE_MINUTES = 30;

/**
 * Consolidation: a course you have not studied for some days gets forgotten, whether
 * or not you have a nearby deadline. For each active course, suggests a light session
 * when enough days have passed since you last touched it
 * (logged study OR planned task block), only on days with slack.
 */
function planReviewBlocks(
  ctx: PlanContext,
  tasks: SchedulerTask[],
  courses: ReviewCourse[],
): void {
  if (courses.length === 0) return;
  const { config, states } = ctx;
  const normalMinutes = config.reviewBlockMinutes ?? DEFAULT_REVIEW_MINUTES;
  const nearMinutes =
    config.reviewBlockMinutesNearDeadline ?? DEFAULT_REVIEW_MINUTES_NEAR;
  const maxPerDay = config.reviewMaxPerDay ?? DEFAULT_REVIEW_MAX_PER_DAY;
  const dailyCap = config.reviewDailyCapMinutes ?? DEFAULT_REVIEW_DAILY_CAP;

  // Last "touch" per course (day index; negative = in the past).
  const lastTouch = new Map<string, number>(
    courses.map((c) => [c.areaId, -(c.daysSinceStudied ?? 30)]),
  );

  // Days on which each course already has planned task study.
  const taskAreaById = new Map(tasks.map((t) => [t.taskId, t.areaId]));
  const touchedByDay = states.map((state) => {
    const areas = new Set<string>();
    for (const block of ctx.blocks) {
      if (block.date !== state.day.key || block.kind !== 'task') continue;
      const areaId =
        block.areaId || (block.taskId ? taskAreaById.get(block.taskId) : null);
      if (areaId) areas.add(areaId);
    }
    return areas;
  });

  // Most urgent first: assessment in sight, then the longest without study.
  const ordered = [...courses].sort(
    (a, b) =>
      Number(b.hasNearGradedDeadline) - Number(a.hasNearGradedDeadline) ||
      (b.daysSinceStudied ?? 30) - (a.daysSinceStudied ?? 30),
  );

  for (let i = 0; i < states.length; i++) {
    const state = states[i];
    for (const areaId of touchedByDay[i]) lastTouch.set(areaId, i);

    let reviewsToday = 0;
    for (const course of ordered) {
      if (reviewsToday >= maxPerDay) break;

      const gap = course.hasNearGradedDeadline
        ? REVIEW_GAP_DAYS_NEAR
        : REVIEW_GAP_DAYS;
      if (i - (lastTouch.get(course.areaId) ?? -30) < gap) continue;

      const minutes = course.hasNearGradedDeadline
        ? nearMinutes
        : normalMinutes;
      if (state.reviewMinutes + minutes > dailyCap) continue;
      // Only with real slack: never overtime, and margin remains in the day.
      const capacity = config.dailyLimitMinutes - REVIEW_KEEP_FREE_MINUTES;
      if (state.usedMinutes + minutes > capacity) continue;

      const { placed } = placeMinutes(
        ctx,
        state,
        minutes,
        capacity,
        { taskId: null, areaId: course.areaId, kind: 'review' },
        minutes,
      );
      if (placed > 0) {
        lastTouch.set(course.areaId, i);
        reviewsToday += 1;
      }
    }
  }
}

export { sumSlots };
