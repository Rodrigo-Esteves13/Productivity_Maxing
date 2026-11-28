import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { accessibleAreaWhere } from '../areas/area-access';
import { ApprovalRulesService } from '../approval-rules/approval-rules.service';
import { computeCourseRisk } from '../approval-rules/risk-engine';
import type {
  CourseRisk,
  CourseRiskInput,
  RiskReasonCode,
} from '../approval-rules/approval-rules.types';
import type {
  CourseRiskOverview,
  CourseRiskOverviewRow,
  CourseRiskSummary,
} from './course-risk-overview.types';
import {
  confidenceFor,
  failChancePct,
  passChancePct,
} from './course-risk-pass-chance.util';
import { AreaTeachersService } from '../area-teachers/area-teachers.service';
import { getLisbonNow } from '../common/date-key.util';
import {
  summarizeAttendance,
  type AttendanceGroupRow,
} from '../schedule/attendance-summary.util';
import {
  areaAbsenceShare,
  buildRiskComponents,
  sumPostponed,
  sumStudyVsEstimate,
  type RiskComponentRow,
  type RiskTaskRow,
} from './course-risk-input.util';
import {
  COURSE_RISK_DEFAULT_ABSENCE_LIMIT_PCT,
  MAX_TASKS_SCANNED,
  MIN_GRADED_WEIGHT_PCT,
} from './course-risk.constants';

interface PeriodWindow {
  startDate: Date;
  endDate: Date | null;
}

interface CourseGroup {
  areaId: string;
  period: PeriodWindow;
  /** Option of the period's program (rounded interim grades). */
  roundInterimGrades: boolean;
  tasks: RiskTaskRow[];
  components: RiskComponentRow[];
}

// Reasons that come from the course hard rules: they apply even with little graded
// weight (a grade below the component minimum needs no more data).
const HARD_RULE_REASONS: readonly RiskReasonCode[] = [
  'COMPONENT_BELOW_MIN',
  'TOO_MANY_BELOW_SECOND_THRESHOLD',
];

/** Graded weight below the minimum and no hard rule broken: no verdict. */
export function hasTooLittleEvidence(risk: CourseRisk): boolean {
  return (
    risk.gradedWeightPct < MIN_GRADED_WEIGHT_PCT &&
    !risk.reasons.some((r) => HARD_RULE_REASONS.includes(r.code))
  );
}

interface AreaInfo {
  id: string;
  name: string;
  colorHex: string;
}

/** Engine result for a course+period (risk null = engine without verdict). */
interface GroupRisk {
  area: AreaInfo;
  risk: CourseRisk | null;
}

/** assessed by score desc, then not_enough_data; ties by name (stable order). */
function compareOverviewRows(
  a: CourseRiskOverviewRow,
  b: CourseRiskOverviewRow,
): number {
  if (a.status !== b.status) return a.status === 'assessed' ? -1 : 1;
  if (a.risk && b.risk && a.risk.score !== b.risk.score) {
    return b.risk.score - a.risk.score;
  }
  return a.areaName.localeCompare(b.areaName);
}

/** Average weighted by graded weight; simple average if all weights are 0. */
function weightedAvgPassChance(
  rows: readonly { passChancePct: number; gradedWeightPct: number }[],
): number | null {
  if (rows.length === 0) return null;
  const totalWeight = rows.reduce((sum, r) => sum + r.gradedWeightPct, 0);
  if (totalWeight <= 0) {
    return Math.round(
      rows.reduce((sum, r) => sum + r.passChancePct, 0) / rows.length,
    );
  }
  return Math.round(
    rows.reduce((sum, r) => sum + r.passChancePct * r.gradedWeightPct, 0) /
      totalWeight,
  );
}

function buildSummary(courses: CourseRiskOverviewRow[]): CourseRiskSummary {
  const assessed = courses.filter(
    (
      c,
    ): c is CourseRiskOverviewRow & {
      risk: CourseRisk;
      passChancePct: number;
    } => c.risk != null && c.passChancePct != null,
  );
  const count = (levels: readonly CourseRisk['level'][]) =>
    assessed.filter((c) => levels.includes(c.risk.level)).length;

  let worst: (typeof assessed)[number] | null = null;
  for (const c of assessed) {
    if (
      !worst ||
      c.passChancePct < worst.passChancePct ||
      (c.passChancePct === worst.passChancePct &&
        (c.risk.score > worst.risk.score ||
          (c.risk.score === worst.risk.score &&
            c.areaName.localeCompare(worst.areaName) < 0)))
    ) {
      worst = c;
    }
  }

  return {
    totalCourses: courses.length,
    assessedCourses: assessed.length,
    highRiskCourses: count(['high', 'extreme']),
    mediumRiskCourses: count(['medium']),
    lowRiskCourses: count(['low']),
    avgPassChancePct: weightedAvgPassChance(assessed),
    worst: worst
      ? {
          areaId: worst.areaId,
          areaName: worst.areaName,
          passChancePct: worst.passChancePct,
        }
      : null,
    minGradedWeightPct: MIN_GRADED_WEIGHT_PCT,
  };
}

const PERIOD_SELECT = {
  select: {
    startDate: true,
    endDate: true,
    program: { select: { roundInterimGrades: true } },
  },
} as const;

type DatedAttendanceRow = AttendanceGroupRow & { date: Date };

/** Window of classes given: period start until today (or period end). */
function absenceWindow(period: PeriodWindow): { from: Date; to: Date } {
  const { today } = getLisbonNow();
  const last =
    period.endDate && period.endDate < today ? period.endDate : today;
  const endOfLast = new Date(last);
  endOfLast.setUTCHours(23, 59, 59, 999);
  return { from: period.startDate, to: endOfLast };
}

type GroupPeriod = PeriodWindow & { program: { roundInterimGrades: boolean } };

@Injectable()
export class CourseRiskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvalRules: ApprovalRulesService,
    private readonly areaTeachers: AreaTeachersService,
  ) {}

  /**
   * Failure risk per course of the user, from most to least risky.
   * Considers only non-archived periods; courses without any grade or
   * component (nothing to assess) are left out, as are those with less than
   * MIN_GRADED_WEIGHT_PCT of graded weight without a broken hard rule. If the
   * same course appears in more than one active period, the riskiest period
   * counts.
   * With periodId, only that period counts (which must belong to the user,
   * otherwise 404), even if archived, because the user chose it.
   */
  async list(
    userId: string,
    absenceLimitPct: number = COURSE_RISK_DEFAULT_ABSENCE_LIMIT_PCT,
    periodId?: string,
  ): Promise<CourseRisk[]> {
    if (periodId) await this.assertPeriodOwned(userId, periodId);
    const entries = await this.computeGroupRisks(
      userId,
      absenceLimitPct,
      periodId,
      false,
    );

    const worstByArea = new Map<string, CourseRisk>();
    for (const { risk } of entries) {
      if (!risk || hasTooLittleEvidence(risk)) continue;
      const current = worstByArea.get(risk.areaId);
      if (!current || risk.score > current.score) {
        worstByArea.set(risk.areaId, risk);
      }
    }
    return [...worstByArea.values()].sort((a, b) => b.score - a.score);
  }

  /**
   * Risk summary: ALL courses with at least one task or component in scope,
   * also those without enough data (status not_enough_data).
   * Same period and ownership rule as list().
   */
  async overview(
    userId: string,
    absenceLimitPct: number = COURSE_RISK_DEFAULT_ABSENCE_LIMIT_PCT,
    periodId?: string,
  ): Promise<CourseRiskOverview> {
    if (periodId) await this.assertPeriodOwned(userId, periodId);
    const entries = await this.computeGroupRisks(
      userId,
      absenceLimitPct,
      periodId,
      true,
    );

    // Per course: the riskiest assessed row; with none, a single
    // not_enough_data row (with the largest graded weight seen).
    const byArea = new Map<string, CourseRiskOverviewRow>();
    for (const { area, risk } of entries) {
      const assessed = risk != null && !hasTooLittleEvidence(risk);
      const row: CourseRiskOverviewRow = assessed
        ? this.assessedRow(area, risk)
        : {
            areaId: area.id,
            areaName: area.name,
            colorHex: area.colorHex,
            status: 'not_enough_data',
            risk: null,
            passChancePct: null,
            failChancePct: null,
            confidence: null,
            gradedWeightPct: risk?.gradedWeightPct ?? 0,
          };
      const current = byArea.get(area.id);
      if (!current || this.isBetterRow(row, current)) byArea.set(area.id, row);
    }

    const courses = [...byArea.values()].sort(compareOverviewRows);
    return { courses, summary: buildSummary(courses) };
  }

  private assessedRow(area: AreaInfo, risk: CourseRisk): CourseRiskOverviewRow {
    const pass = passChancePct(risk);
    return {
      areaId: area.id,
      areaName: area.name,
      colorHex: area.colorHex,
      status: 'assessed',
      risk,
      passChancePct: pass,
      failChancePct: failChancePct(pass),
      confidence: confidenceFor(risk.gradedWeightPct),
      gradedWeightPct: risk.gradedWeightPct,
    };
  }

  /** assessed beats not_enough_data; among assessed, higher score; otherwise more assessed weight. */
  private isBetterRow(
    candidate: CourseRiskOverviewRow,
    current: CourseRiskOverviewRow,
  ): boolean {
    if (candidate.status !== current.status) {
      return candidate.status === 'assessed';
    }
    if (candidate.risk && current.risk) {
      return candidate.risk.score > current.risk.score;
    }
    return candidate.gradedWeightPct > current.gradedWeightPct;
  }

  /**
   * Risk computed per course+period, BEFORE the evidence filter.
   * includeEmpty: includes groups with nothing assessable (only for the overview).
   */
  private async computeGroupRisks(
    userId: string,
    absenceLimitPct: number,
    periodId: string | undefined,
    includeEmpty: boolean,
  ): Promise<GroupRisk[]> {
    const groups = await this.loadGroups(userId, periodId, includeEmpty);
    if (groups.length === 0) return [];

    const areaIds = [...new Set(groups.map((g) => g.areaId))];
    const [areas, teacherStats, subjectsByArea] = await Promise.all([
      this.prisma.area.findMany({
        where: { id: { in: areaIds }, ...accessibleAreaWhere(userId) },
        select: { id: true, name: true, colorHex: true },
      }),
      this.areaTeachers.teacherStatsForUser(userId),
      this.loadScheduleSubjects(userId, areaIds),
    ]);
    const now = new Date();
    const areaById = new Map(areas.map((a) => [a.id, a]));
    // A single request for the rules of all courses (only the accessible ones).
    const rulesByArea = await this.approvalRules.resolveRulesForAreas(
      userId,
      areas.map((a) => a.id),
    );

    const attendanceRows = await this.loadAttendanceRows(
      userId,
      groups,
      subjectsByArea,
    );

    const computed = groups.map((group): GroupRisk | null => {
      const area = areaById.get(group.areaId);
      const resolved = rulesByArea.get(group.areaId);
      if (!area || !resolved) return null;
      const absenceSharePct = this.absenceShareFor(
        attendanceRows,
        subjectsByArea.get(group.areaId) ?? [],
        group.period,
      );
      const input: CourseRiskInput = {
        areaId: area.id,
        areaName: area.name,
        colorHex: area.colorHex,
        rules: resolved.rules,
        components: buildRiskComponents(
          group.tasks,
          group.components,
          group.roundInterimGrades,
        ),
        ...sumStudyVsEstimate(group.tasks, now),
        absenceSharePct,
        absenceLimitPct,
        postponedCount: sumPostponed(group.tasks),
        teacher: teacherStats.get(group.areaId) ?? null,
      };
      return { area, risk: computeCourseRisk(input) };
    });
    return computed.filter((entry): entry is GroupRisk => entry !== null);
  }

  /** AcademicPeriod has no userId: ownership comes from the program. */
  private async assertPeriodOwned(
    userId: string,
    periodId: string,
  ): Promise<void> {
    const period = await this.prisma.academicPeriod.findFirst({
      where: { id: periodId, program: { userId } },
      select: { id: true },
    });
    if (!period) throw new NotFoundException('Period not found or no access.');
  }

  /**
   * Tasks and components of the user, per course+period: only the requested
   * period, or all non-archived ones when there is no periodId.
   */
  private async loadGroups(
    userId: string,
    periodId?: string,
    includeEmpty = false,
  ): Promise<CourseGroup[]> {
    const taskPeriodWhere = periodId
      ? { periodId }
      : { periodId: { not: null }, period: { isArchived: false } };
    const componentPeriodWhere = periodId
      ? { periodId }
      : { period: { isArchived: false } };
    const [tasks, components] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          userId,
          ...taskPeriodWhere,
        },
        select: {
          areaId: true,
          periodId: true,
          title: true,
          date: true,
          completedAt: true,
          weightPercentage: true,
          realGrade: true,
          recurrenceFrequency: true,
          estimatedMinutes: true,
          recalledStudyMinutes: true,
          postponedCount: true,
          period: PERIOD_SELECT,
          studySessions: {
            where: { userId, endedAt: { not: null } },
            select: { startedAt: true, endedAt: true },
          },
        },
        orderBy: { id: 'asc' },
        take: MAX_TASKS_SCANNED,
      }),
      this.prisma.gradeComponent.findMany({
        where: { userId, ...componentPeriodWhere },
        select: {
          areaId: true,
          periodId: true,
          name: true,
          weightPercentage: true,
          aggregation: true,
          bestOfCount: true,
          entries: { select: { grade: true } },
          period: PERIOD_SELECT,
        },
      }),
    ]);

    const groups = new Map<string, CourseGroup>();
    const groupFor = (
      areaId: string,
      periodId: string | null,
      period: GroupPeriod | null,
    ): CourseGroup | null => {
      if (!periodId || !period) return null;
      const key = `${areaId}|${periodId}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          areaId,
          period: { startDate: period.startDate, endDate: period.endDate },
          roundInterimGrades: period.program.roundInterimGrades,
          tasks: [],
          components: [],
        };
        groups.set(key, group);
      }
      return group;
    };

    for (const { areaId, periodId, period, ...task } of tasks) {
      groupFor(areaId, periodId, period)?.tasks.push(task);
    }
    for (const { areaId, periodId, period, ...component } of components) {
      groupFor(areaId, periodId, period)?.components.push(component);
    }

    // list(): only courses with something assessable (tasks with grade/weight or
    // components). overview(): all that have any task or component.
    if (includeEmpty) return [...groups.values()];
    return [...groups.values()].filter(
      (group) =>
        group.components.length > 0 ||
        group.tasks.some(
          (t) => t.weightPercentage != null || t.realGrade != null,
        ),
    );
  }

  /** Timetable texts linked to each course (only the user's links). */
  private async loadScheduleSubjects(
    userId: string,
    areaIds: string[],
  ): Promise<Map<string, string[]>> {
    const links = await this.prisma.areaScheduleLink.findMany({
      where: { userId, areaId: { in: areaIds } },
      select: { areaId: true, scheduleSubject: true },
    });
    const byArea = new Map<string, string[]>();
    for (const link of links) {
      const list = byArea.get(link.areaId) ?? [];
      list.push(link.scheduleSubject);
      byArea.set(link.areaId, list);
    }
    return byArea;
  }

  /**
   * A single attendance groupBy for all courses: subject in all the texts,
   * window from the oldest period to the latest end. Also groups by day so
   * each course can filter its own window in memory (same result as one query
   * per course).
   */
  private async loadAttendanceRows(
    userId: string,
    groups: CourseGroup[],
    subjectsByArea: Map<string, string[]>,
  ): Promise<DatedAttendanceRow[]> {
    const windows = groups
      .filter((g) => (subjectsByArea.get(g.areaId) ?? []).length > 0)
      .map((g) => absenceWindow(g.period));
    if (windows.length === 0) return [];
    const subjects = [
      ...new Set(groups.flatMap((g) => subjectsByArea.get(g.areaId) ?? [])),
    ];
    const from = new Date(Math.min(...windows.map((w) => w.from.getTime())));
    const to = new Date(Math.max(...windows.map((w) => w.to.getTime())));
    const rows = await this.prisma.classOccurrence.groupBy({
      by: ['subject', 'attended', 'date'],
      where: {
        userId,
        subject: { in: subjects },
        date: { gte: from, lte: to },
        cancelled: false,
      },
      _count: { _all: true },
    });
    return rows;
  }

  /**
   * Absences over the classes given between the period start and today (or the
   * period end, if past): same window as the weekly absence warning.
   */
  private absenceShareFor(
    rows: DatedAttendanceRow[],
    subjects: string[],
    period: PeriodWindow,
  ): number | null {
    if (subjects.length === 0) return null;
    const { from, to } = absenceWindow(period);
    const wanted = new Set(subjects);
    const inWindow = rows.filter(
      (r) => wanted.has(r.subject) && r.date >= from && r.date <= to,
    );
    return areaAbsenceShare(summarizeAttendance(inWindow));
  }
}
