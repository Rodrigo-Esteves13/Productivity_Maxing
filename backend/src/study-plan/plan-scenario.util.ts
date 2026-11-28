import { computeComponentGrade } from '../grade-components/grade-component.util';
import type { GradeAggregationKind } from '../grade-components/grade-components.constants';

// Pure logic (no DB) of the "If all goes according to plan" card: the final
// grade of each course if you get the target grade on everything left and
// follow the study plan, next to the current projection.
//
// Rules (decided in backlog idea N26):
// - Graded task that already has a grade: the real grade counts, in both scenarios.
// - Pending graded task: in the plan the target grade counts; without a target, the
//   grade projected from the plan study time; with neither, the median (below).
//   In the current projection only the projected grade counts (without it, left out).
// - Behaviour components (attendance, participation, mini assessments:
//   GradeComponent) have no target. In the plan, the missing entries (or the
//   whole component, with no entries) take the MEDIAN of your grades already
//   entered in that course; with none, the median of your grades in the other
//   courses of the period; with nothing, they are left out and that is said. Median
//   instead of mean so a very good or very bad grade does not pull everything.
// - Recurring series (the same weekly quiz) count the weight ONCE, as in
//   computeWeightedAverage (grade-average.util.ts).

export interface ScenarioTask {
  areaId: string;
  title: string;
  weightPercentage: number;
  realGrade: number | null;
  targetGrade: number | null;
  // Grade projected by GradeProjectionService (plan study time).
  projectedGrade: number | null;
  isRecurring: boolean;
}

export interface ScenarioComponent {
  areaId: string;
  name: string;
  weightPercentage: number;
  aggregation: GradeAggregationKind;
  bestOfCount: number | null;
  expectedEntries: number | null;
  grades: number[];
}

export type FillSource = 'course_median' | 'period_median';

export interface ScenarioFill {
  // Name of the component or title of the task that took the median.
  label: string;
  kind: 'component' | 'task';
  weightPercentage: number;
  grade: number;
  source: FillSource;
}

export interface CourseScenario {
  areaId: string;
  // Mean of what already has a grade (null with nothing entered).
  currentAverage: number | null;
  // Carrying on as is: real grades + grades projected from study. null
  // when some pending assessment has no projection (not enough
  // data): a mean over only part of the assessments would mislead.
  projectedFinal: number | null;
  // Tudo segundo o plano: reais + alvos + medianas.
  planFinal: number | null;
  // planFinal - projectedFinal (null if either is missing).
  delta: number | null;
  // Weight (in %) with a grade in the plan scenario, and what was left without a value.
  plannedWeight: number;
  missingWeight: number;
  fills: ScenarioFill[];
}

export function median(values: number[]): number | null {
  const valid = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1
    ? valid[mid]
    : (valid[mid - 1] + valid[mid]) / 2;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

interface WeightedItem {
  weight: number;
  grade: number | null;
}

function weightedAverage(items: WeightedItem[]): number | null {
  let sum = 0;
  let weight = 0;
  for (const item of items) {
    if (item.grade === null) continue;
    sum += item.grade * item.weight;
    weight += item.weight;
  }
  return weight > 0 ? round2(sum / weight) : null;
}

const meanOrNull = (values: (number | null)[]): number | null => {
  const valid = values.filter((v): v is number => v !== null);
  return valid.length > 0
    ? valid.reduce((a, b) => a + b, 0) / valid.length
    : null;
};

interface TaskGroup {
  title: string;
  weight: number;
  real: (number | null)[];
  plan: (number | null)[];
  projected: (number | null)[];
  // There is some pending occurrence without target or projection (needs the median).
  needsFill: boolean;
}

/** Merges the occurrences of each recurring series into a single item. */
function groupTasks(tasks: ScenarioTask[]): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  let single = 0;
  for (const task of tasks) {
    const key = task.isRecurring
      ? `series:${task.title}`
      : `single:${single++}`;
    const group = groups.get(key) ?? {
      title: task.title,
      weight: 0,
      real: [],
      plan: [],
      projected: [],
      needsFill: false,
    };
    group.weight = Math.max(group.weight, task.weightPercentage);
    if (task.realGrade !== null) {
      group.real.push(task.realGrade);
      group.plan.push(task.realGrade);
      group.projected.push(task.realGrade);
    } else {
      const planned = task.targetGrade ?? task.projectedGrade;
      group.plan.push(planned);
      group.projected.push(task.projectedGrade);
      if (planned === null) group.needsFill = true;
    }
    groups.set(key, group);
  }
  return [...groups.values()];
}

const keepGrade = (grade: number) => grade;

/**
 * Scenario of a course. `periodMedian` is the median of the grades of ALL the
 * courses in the period (fallback when this one has no grades yet).
 * `roundComponentGrade` (program roundInterimGrades) rounds the AGGREGATED
 * grade of each component with real entries only, once, as in
 * grade-scenario.ts: entries are never rounded one by one.
 */
export function buildCourseScenario(
  areaId: string,
  tasks: ScenarioTask[],
  components: ScenarioComponent[],
  periodMedian: number | null,
  roundComponentGrade: (grade: number) => number = keepGrade,
): CourseScenario {
  const knownGrades = [
    ...tasks.flatMap((t) => (t.realGrade !== null ? [t.realGrade] : [])),
    ...components.flatMap((c) => c.grades),
  ];
  const courseMedian = median(knownGrades);
  const fill =
    courseMedian !== null
      ? { grade: courseMedian, source: 'course_median' as const }
      : periodMedian !== null
        ? { grade: periodMedian, source: 'period_median' as const }
        : null;

  const current: WeightedItem[] = [];
  const projected: WeightedItem[] = [];
  const plan: WeightedItem[] = [];
  const fills: ScenarioFill[] = [];
  let missingWeight = 0;
  let projectionIncomplete = false;

  for (const group of groupTasks(tasks)) {
    current.push({ weight: group.weight, grade: meanOrNull(group.real) });
    if (group.projected.includes(null)) projectionIncomplete = true;
    projected.push({
      weight: group.weight,
      grade: meanOrNull(group.projected),
    });
    const planValues = group.plan.map((g) => g ?? fill?.grade ?? null);
    const planGrade = planValues.includes(null) ? null : meanOrNull(planValues);
    plan.push({ weight: group.weight, grade: planGrade });
    if (planGrade === null) missingWeight += group.weight;
    else if (group.needsFill && fill) {
      fills.push({
        label: group.title,
        kind: 'task',
        weightPercentage: group.weight,
        ...fill,
      });
    }
  }

  for (const component of components) {
    const aggregated = computeComponentGrade(
      component.grades,
      component.aggregation,
      component.bestOfCount,
    );
    const known = aggregated === null ? null : roundComponentGrade(aggregated);
    current.push({ weight: component.weightPercentage, grade: known });
    projected.push({ weight: component.weightPercentage, grade: known });

    const missingEntries =
      component.grades.length === 0
        ? Math.max(1, component.expectedEntries ?? 1)
        : Math.max(
            0,
            (component.expectedEntries ?? 0) - component.grades.length,
          );
    if (missingEntries === 0 || !fill) {
      plan.push({ weight: component.weightPercentage, grade: known });
      if (known === null) missingWeight += component.weightPercentage;
      continue;
    }
    const filled = computeComponentGrade(
      [...component.grades, ...Array<number>(missingEntries).fill(fill.grade)],
      component.aggregation,
      component.bestOfCount,
    );
    plan.push({ weight: component.weightPercentage, grade: filled });
    fills.push({
      label: component.name,
      kind: 'component',
      weightPercentage: component.weightPercentage,
      ...fill,
    });
  }

  const totalWeight = plan.reduce((sum, item) => sum + item.weight, 0);
  const projectedFinal = projectionIncomplete
    ? null
    : weightedAverage(projected);
  const planFinal = weightedAverage(plan);
  return {
    areaId,
    currentAverage: weightedAverage(current),
    projectedFinal,
    planFinal,
    delta:
      projectedFinal !== null && planFinal !== null
        ? round2(planFinal - projectedFinal)
        : null,
    plannedWeight: round2(totalWeight - missingWeight),
    missingWeight: round2(missingWeight),
    fills,
  };
}
