import type { GradeAggregation, GradeComponent, Task } from '../types/models';

// Dashboard plan mode ("if everything goes as planned"). Same rules as the
// backend (academic-programs/grade-scenario.ts), applied to the tasks and
// components that feed the cards:
// - assessment with weight and no grade: gets the target grade; without a target, the
//   median of your grades in that course; with none, the period one;
// - components: the missing entries are worth that same median.
// Nothing is ever saved: it only changes what the cards show.

export function median(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

// Same as computeComponentGrade (backend/grade-component.util.ts).
const AGGREGATORS: Record<GradeAggregation, (sortedDesc: number[], bestOf: number | null) => number> = {
  AVERAGE: (sorted) => mean(sorted),
  BEST_OF: (sorted, bestOf) =>
    mean(sorted.slice(0, bestOf && bestOf > 0 ? Math.min(bestOf, sorted.length) : sorted.length)),
  DROP_LOWEST: (sorted) => mean(sorted.length > 1 ? sorted.slice(0, -1) : sorted),
};

function componentGrade(grades: number[], aggregation: GradeAggregation, bestOf: number | null): number | null {
  if (grades.length === 0) return null;
  return round2(AGGREGATORS[aggregation]([...grades].sort((a, b) => b - a), bestOf));
}

const key = (areaId: string, periodId: string | null | undefined) => `${areaId}|${periodId ?? ''}`;

export type PlanFill = (areaId: string, periodId: string | null | undefined) => number | null;

/** Median used for filling: the course one in the period, otherwise the period one. */
export function buildPlanFill(tasks: Task[], components: GradeComponent[]): PlanFill {
  const byArea = new Map<string, number[]>();
  const byPeriod = new Map<string, number[]>();
  const remember = (areaId: string, periodId: string | null | undefined, grade: number) => {
    const a = key(areaId, periodId);
    byArea.set(a, [...(byArea.get(a) ?? []), grade]);
    const p = periodId ?? '';
    byPeriod.set(p, [...(byPeriod.get(p) ?? []), grade]);
  };
  for (const t of tasks) if (t.realGrade !== null) remember(t.areaId, t.periodId, t.realGrade);
  for (const c of components) for (const e of c.entries) remember(c.areaId, c.periodId, e.grade);
  return (areaId, periodId) =>
    median(byArea.get(key(areaId, periodId)) ?? []) ?? median(byPeriod.get(periodId ?? '') ?? []);
}

export function applyPlanToTasks(tasks: Task[], fill: PlanFill): Task[] {
  return tasks.map((task) => {
    if (task.realGrade !== null || (task.weightPercentage ?? 0) <= 0) return task;
    const planned = task.targetGrade ?? fill(task.areaId, task.periodId);
    return planned === null ? task : { ...task, realGrade: planned };
  });
}

export function applyPlanToComponents(components: GradeComponent[], fill: PlanFill): GradeComponent[] {
  return components.map((component) => {
    const grades = component.entries.map((e) => e.grade);
    const missing =
      grades.length === 0
        ? Math.max(1, component.expectedEntries ?? 1)
        : Math.max(0, (component.expectedEntries ?? 0) - grades.length);
    const value = missing > 0 ? fill(component.areaId, component.periodId) : null;
    if (value === null) return component;
    const filled = [...grades, ...Array<number>(missing).fill(value)];
    return { ...component, grade: componentGrade(filled, component.aggregation, component.bestOfCount) };
  });
}
