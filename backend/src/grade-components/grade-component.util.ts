import type { GradeAggregationKind } from './grade-components.constants';

// Pure functions (no DB): combine the grades of a component into a single grade and
// convert components into "assessed items" for the course averages.

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Grade of a component from the grades of its entries.
 * - AVERAGE: average of all.
 * - BEST_OF: average of the `bestOfCount` best (without `bestOfCount`, all).
 * - DROP_LOWEST: average without the worst (with only 1 entry, that entry).
 * No entries -> null (not included in averages: a made-up 0 would pull the
 * average down).
 */
export function computeComponentGrade(
  grades: number[],
  aggregation: GradeAggregationKind,
  bestOfCount?: number | null,
): number | null {
  const valid = grades.filter((g) => Number.isFinite(g));
  if (valid.length === 0) return null;

  const sortedDesc = [...valid].sort((a, b) => b - a);

  switch (aggregation) {
    case 'BEST_OF': {
      const count =
        bestOfCount && bestOfCount > 0
          ? Math.min(bestOfCount, sortedDesc.length)
          : sortedDesc.length;
      return round2(mean(sortedDesc.slice(0, count)));
    }
    case 'DROP_LOWEST': {
      const kept = sortedDesc.length > 1 ? sortedDesc.slice(0, -1) : sortedDesc;
      return round2(mean(kept));
    }
    case 'AVERAGE':
    default:
      return round2(mean(valid));
  }
}

export interface ComponentForAverage {
  areaId: string;
  periodId: string;
  weightPercentage: number;
  aggregation: GradeAggregationKind;
  bestOfCount: number | null;
  entries: { grade: number }[];
}

export interface ComponentGradedItem {
  areaId: string;
  periodId: string;
  realGrade: number;
  weightPercentage: number;
}

/**
 * Components -> items in the same format as graded tasks
 * (realGrade + weightPercentage), ready for computeWeightedAverage.
 * Components without grades are left out.
 */
export function componentsToGradedItems(
  components: ComponentForAverage[],
): ComponentGradedItem[] {
  const items: ComponentGradedItem[] = [];
  for (const component of components) {
    const grade = computeComponentGrade(
      component.entries.map((e) => e.grade),
      component.aggregation,
      component.bestOfCount,
    );
    if (grade === null) continue;
    items.push({
      areaId: component.areaId,
      periodId: component.periodId,
      realGrade: grade,
      weightPercentage: component.weightPercentage,
    });
  }
  return items;
}
