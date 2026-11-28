import type { RiskComponentInput } from '../approval-rules/approval-rules.types';
import { computeComponentGrade } from '../grade-components/grade-component.util';
import {
  roundInterimGrade,
  withInterimRounding,
} from '../academic-programs/grade-average.util';
import type { GradeAggregationKind } from '../grade-components/grade-components.constants';
import { resolveStudyMinutes } from '../common/session-minutes.util';
import { absenceShare, MIN_HELD_CLASSES } from '../schedule/absence-limit.util';
import type { SubjectAttendance } from '../schedule/attendance-summary.util';

// Pure functions (no DB) that turn DB rows into the CourseRiskInput.

export interface RiskTaskRow {
  title: string;
  date: Date;
  completedAt: Date | null;
  weightPercentage: number | null;
  realGrade: number | null;
  recurrenceFrequency: string | null;
  estimatedMinutes: number | null;
  recalledStudyMinutes: number | null;
  postponedCount: number;
  studySessions: { startedAt: Date; endedAt: Date | null }[];
}

export interface RiskComponentRow {
  name: string;
  weightPercentage: number;
  aggregation: GradeAggregationKind;
  bestOfCount: number | null;
  entries: { grade: number }[];
}

/**
 * Tasks with weight or grade + grade components -> engine components.
 * A recurring series (same title) is worth the weight ONCE, with the average
 * of the graded occurrences and the largest weight: the same rule as
 * grade-average.util.ts (collapseRecurringSeries) and weight-budget.ts.
 * A task without weight is not a component (counts nothing for the risk,
 * unlike the simple averages): otherwise it became a 1% component that
 * triggered the hard rules (minimum grade per component) with very little
 * information.
 * roundInterimGrades (program option): each task and component grade is
 * rounded to an integer before any calculation (15.5 counts as 16).
 */
export function buildRiskComponents(
  rawTasks: RiskTaskRow[],
  components: RiskComponentRow[],
  roundInterimGrades = false,
): RiskComponentInput[] {
  const tasks = withInterimRounding(rawTasks, roundInterimGrades);
  const result: RiskComponentInput[] = [];
  const series = new Map<
    string,
    { gradeSum: number; graded: number; weight: number | null }
  >();

  for (const task of tasks) {
    if (task.weightPercentage == null) continue;
    if (!task.recurrenceFrequency) {
      result.push({
        label: task.title,
        weightPct: task.weightPercentage,
        grade: task.realGrade,
      });
      continue;
    }
    const entry = series.get(task.title) ?? {
      gradeSum: 0,
      graded: 0,
      weight: null,
    };
    if (task.realGrade != null) {
      entry.gradeSum += task.realGrade;
      entry.graded += 1;
    }
    entry.weight = Math.max(entry.weight ?? 0, task.weightPercentage);
    series.set(task.title, entry);
  }

  for (const [title, entry] of series) {
    if (entry.weight === null) continue;
    result.push({
      label: title,
      weightPct: entry.weight,
      grade: entry.graded > 0 ? entry.gradeSum / entry.graded : null,
    });
  }

  for (const component of components) {
    result.push({
      label: component.name,
      weightPct: component.weightPercentage,
      grade: roundInterimGrade(
        computeComponentGrade(
          component.entries.map((e) => e.grade),
          component.aggregation,
          component.bestOfCount,
        ),
        roundInterimGrades,
      ),
    });
  }
  return result;
}

/**
 * Studied vs estimated minutes, only over "already due" tasks: the date has
 * passed, or they are completed, or they already have a grade. Future ones are
 * left out (on both sides), otherwise the start of the semester always looked
 * like little study.
 * Only counts tasks with an estimate; with none, both are null (the engine
 * ignores the signal). The values are whole minutes.
 */
export function isTaskDue(task: RiskTaskRow, now: Date): boolean {
  return (
    task.date.getTime() <= now.getTime() ||
    task.completedAt != null ||
    task.realGrade != null
  );
}

export function sumStudyVsEstimate(
  tasks: RiskTaskRow[],
  now: Date,
): {
  studiedMinutes: number | null;
  estimatedMinutes: number | null;
} {
  let studied = 0;
  let estimated = 0;
  for (const task of tasks) {
    if (!task.estimatedMinutes || task.estimatedMinutes <= 0) continue;
    if (!isTaskDue(task, now)) continue;
    estimated += task.estimatedMinutes;
    studied += resolveStudyMinutes(
      task.studySessions,
      task.recalledStudyMinutes,
    );
  }
  if (estimated === 0) return { studiedMinutes: null, estimatedMinutes: null };
  return { studiedMinutes: studied, estimatedMinutes: estimated };
}

export function sumPostponed(tasks: RiskTaskRow[]): number {
  return tasks.reduce((sum, task) => sum + task.postponedCount, 0);
}

/**
 * Absence percentage of the course, adding up all timetable texts linked to
 * it. null if there are not enough classes given (with few classes
 * 1 absence would already be a huge percentage).
 */
export function areaAbsenceShare(rows: SubjectAttendance[]): number | null {
  if (rows.length === 0) return null;
  const total = rows.reduce(
    (acc, row) => ({
      subject: acc.subject,
      attended: acc.attended + row.attended,
      missed: acc.missed + row.missed,
      unmarked: acc.unmarked + row.unmarked,
    }),
    { subject: '', attended: 0, missed: 0, unmarked: 0 },
  );
  const held = total.attended + total.missed + total.unmarked;
  if (held < MIN_HELD_CLASSES) return null;
  return absenceShare(total);
}
