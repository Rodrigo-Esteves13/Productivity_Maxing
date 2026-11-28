import { Injectable } from '@nestjs/common';
import { DateCertainty, Difficulty, Effort, Prisma } from '@prisma/client';
import { hasFirmDate } from '../common/task-readiness.util';
import { PrismaService } from '../prisma/prisma.service';
import { ScheduleService } from '../schedule/schedule.service';
import {
  StudySessionsService,
  HOUR_BUCKET_SIZE,
} from '../study-sessions/study-sessions.service';
import { WorkShiftsService } from '../work-shifts/work-shifts.service';
import { PredictionService } from '../prediction/prediction.service';
import { DIFFICULTY_WEIGHT } from '../common/difficulty-weight.util';
import {
  hasStudyTimeWhere,
  resolveFocusedStudyMinutes,
  sumFocusedSessionMinutes,
} from '../common/session-minutes.util';
import type { PredictionMethod } from '../prediction/prediction.types';
import { loadAggregatedTaskSessions } from '../prediction/task-study-time.loader';
import { addUtcDays, getLisbonNow, toDateKey } from '../common/date-key.util';
import {
  DEFAULT_DAILY_STUDY_LIMIT_MINUTES,
  MINUTES_PER_DAY,
  MIN_BLOCK_MINUTES,
  MIN_HISTORY_SAMPLES,
  OVERTIME_EXTRA_MINUTES_PER_DAY,
  PLANNING_HORIZON_DAYS,
  TASK_LOOKAHEAD_DAYS,
  REVIEW_COURSE_PAST_DAYS,
  REVIEW_COURSE_FUTURE_DAYS,
  NEAR_DEADLINE_DAYS,
  LAST_STUDIED_LOOKBACK_DAYS,
  SURPRISE_READY_WITHIN_DAYS,
} from './study-plan.constants';
import {
  buildFreeSlots,
  clamp,
  planStudyBlocks,
  sumSlots,
  type Interval,
  type ReviewCourse,
  type SchedulerDay,
  type SchedulerTask,
} from './study-plan.scheduler';
import {
  computeNeededMinutes,
  resolveEstimate,
  type ResolvedEstimate,
} from './study-plan.estimates';
import { resolveCapacityStatus } from './study-plan.summary';
import { UpdateStudyPlanSettingsDto } from './dto/update-study-plan-settings.dto';
import type {
  CourseForecast,
  StudyPlanDay,
  StudyPlanResult,
  StudyPlanTask,
} from './study-plan.types';
import { ItineraryService } from '../schedule/itinerary.service';
import { MS_PER_DAY } from '../common/time.constants';

export interface EstimableTask {
  id: string;
  taskTypeId: string;
  areaId: string;
  difficulty: Difficulty;
  effort: Effort | null;
  weightPercentage: number | null;
  estimatedMinutes: number | null;
  studySessions: {
    startedAt: Date;
    endedAt: Date | null;
    focusRating: number | null;
  }[];
}

// Fields that any task query for estimation has to select.
export const ESTIMABLE_TASK_SELECT = {
  id: true,
  title: true,
  difficulty: true,
  effort: true,
  weightPercentage: true,
  estimatedMinutes: true,
  taskTypeId: true,
  areaId: true,
  studySessions: {
    where: { endedAt: { not: null } },
    select: { startedAt: true, endedAt: true, focusRating: true },
  },
} satisfies Prisma.TaskSelect;

interface HistoryBucket {
  sum: number;
  count: number;
}

interface CourseHistory {
  all: HistoryBucket;
  graded: HistoryBucket;
  ungraded: HistoryBucket;
  totalMinutes: number;
}

function emptyHistory(): CourseHistory {
  return {
    all: { sum: 0, count: 0 },
    graded: { sum: 0, count: 0 },
    ungraded: { sum: 0, count: 0 },
    totalMinutes: 0,
  };
}

function averageOf(bucket: HistoryBucket | undefined): number | null {
  return bucket && bucket.count > 0
    ? Math.round(bucket.sum / bucket.count)
    : null;
}

type PlanDeadlineTask = {
  date: Date;
  dateCertainty: DateCertainty;
  submissionDate?: Date | null;
};

// Day on which the work has to be ready: the submission in a two-phase
// assignment (with a scheduled date), otherwise the task date.
function workDueKey(task: PlanDeadlineTask): string {
  return task.submissionDate && hasFirmDate(task.dateCertainty)
    ? toDateKey(task.submissionDate)
    : toDateKey(task.date);
}

// Last day over which the plan spreads the study. In a surprise assessment the
// date is only the limit: the goal is to be ready early, so the
// earlier of that date and SURPRISE_READY_WITHIN_DAYS days from now is used. In a
// two-phase assignment the work has to be ready at submission, not at the
// presentation.
export function planningDeadlineKey(
  task: PlanDeadlineTask,
  today: Date,
): string {
  if (task.dateCertainty !== DateCertainty.SURPRISE) return workDueKey(task);
  const readyBy = addUtcDays(today, SURPRISE_READY_WITHIN_DAYS);
  return toDateKey(task.date < readyBy ? task.date : readyBy);
}

export interface ResolvedTaskEstimate {
  estimate: ResolvedEstimate;
  logged: number;
  needed: number;
}

@Injectable()
export class StudyPlanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduleService: ScheduleService,
    private readonly studySessionsService: StudySessionsService,
    private readonly workShiftsService: WorkShiftsService,
    private readonly predictionService: PredictionService,
    private readonly itineraryService: ItineraryService,
  ) {}

  async generate(userId: string, days: number): Promise<StudyPlanResult> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        quietHoursStart: true,
        quietHoursEnd: true,
        dailyStudyLimitMinutes: true,
      },
    });
    const dailyLimitMinutes =
      user.dailyStudyLimitMinutes ?? DEFAULT_DAILY_STUDY_LIMIT_MINUTES;

    const { today, nowMinutes } = getLisbonNow();
    // The plan always looks at ~4 weeks (for the pace and to warn early),
    // but only returns `days` days of blocks.
    const horizonDays = Math.max(days, PLANNING_HORIZON_DAYS);
    const rangeEnd = addUtcDays(today, horizonDays - 1);
    const returnEndKey = toDateKey(addUtcDays(today, days - 1));
    const lookaheadEnd = addUtcDays(today, TASK_LOOKAHEAD_DAYS);

    const [classes, shifts, heatmap, tasks, reviewCourses] = await Promise.all([
      this.scheduleService.findRange(userId, today, rangeEnd),
      this.workShiftsService.expandRange(
        userId,
        toDateKey(today),
        toDateKey(rangeEnd),
      ),
      this.studySessionsService.getHeatmap(userId),
      // Pending tasks with a deadline inside the window (or already overdue).
      // Archived periods never generate suggestions; Task.periodId is
      // optional, so tasks without a period also get in (a filter
      // only on `period: { isArchived: false }` excluded them).
      this.prisma.task.findMany({
        where: {
          userId,
          progressStatus: { not: 'COMPLETED' },
          // Locked without an opening date: there is nothing to plan yet.
          isBlocked: false,
          // Far deadlines too: they enter today's pace (see scheduler).
          date: { lte: lookaheadEnd },
          OR: [{ periodId: null }, { period: { isArchived: false } }],
        },
        select: {
          id: true,
          title: true,
          date: true,
          academicType: { select: { isEvent: true } },
          difficulty: true,
          effort: true,
          dateCertainty: true,
          availableFrom: true,
          submissionDate: true,
          weightPercentage: true,
          estimatedMinutes: true,
          taskTypeId: true,
          areaId: true,
          area: { select: { name: true, colorHex: true } },
          studySessions: {
            where: { endedAt: { not: null } },
            select: { startedAt: true, endedAt: true, focusRating: true },
          },
        },
        orderBy: { date: 'asc' },
      }),
      this.loadReviewCourses(userId, today),
    ]);

    const estimates = await this.resolveEstimates(userId, tasks);

    // dayOfWeek x hourBucket -> minutes, to prefer free slots
    // in the hours where the user historically studies the most.
    const heatmapScore = new Map<string, number>();
    for (const cell of heatmap) {
      heatmapScore.set(
        `${cell.dayOfWeek}:${cell.hourBucket}`,
        cell.totalMinutes,
      );
    }

    // Trips decided by the itinerary (goes home between two items only if there
    // is time; otherwise goes straight). They take up time like classes.
    const legsByDate = await this.itineraryService.buildRange(
      userId,
      classes.map((c) => ({
        id: c.id,
        date: toDateKey(c.date),
        startMinutes: c.startMinutes,
        endMinutes: c.endMinutes,
      })),
      shifts,
    );
    const toInterval = (start: number, end: number): Interval => ({
      start: clamp(start, 0, MINUTES_PER_DAY),
      end: clamp(end, 0, MINUTES_PER_DAY),
    });

    const schedulerDays: SchedulerDay[] = [];
    for (let i = 0; i < horizonDays; i++) {
      const day = addUtcDays(today, i);
      const key = toDateKey(day);
      const dayClasses = classes.filter((c) => toDateKey(c.date) === key);
      const dayShifts = shifts.filter((s) => s.date === key);

      const busy: Interval[] = [
        ...dayClasses.map((c) => toInterval(c.startMinutes, c.endMinutes)),
        ...dayShifts.map((s) => toInterval(s.startMinutes, s.endMinutes)),
        ...(legsByDate.get(key) ?? []).map((leg) =>
          toInterval(leg.start, leg.end),
        ),
      ];

      schedulerDays.push({
        key,
        dayOfWeek: day.getUTCDay(),
        classMinutes: dayClasses.reduce(
          (sum, c) => sum + (c.endMinutes - c.startMinutes),
          0,
        ),
        workMinutes: dayShifts.reduce(
          (sum, s) => sum + (s.endMinutes - s.startMinutes),
          0,
        ),
        freeSlots: buildFreeSlots(
          busy,
          user.quietHoursStart,
          user.quietHoursEnd,
          i === 0 ? nowMinutes : 0,
        ),
      });
    }

    const resolvedByTaskId = estimates.byTaskId;

    const schedulerTasks: SchedulerTask[] = tasks.map((task) => ({
      taskId: task.id,
      areaId: task.areaId,
      isEvent: task.academicType?.isEvent ?? false,
      deadlineKey: planningDeadlineKey(task, today),
      firstUsableKey: task.availableFrom
        ? toDateKey(task.availableFrom)
        : undefined,
      weightPercentage: task.weightPercentage,
      difficultyRank: DIFFICULTY_WEIGHT[task.difficulty],
      neededMinutes: resolvedByTaskId.get(task.id)?.needed ?? 0,
    }));

    const output = planStudyBlocks(
      schedulerDays,
      schedulerTasks,
      {
        dailyLimitMinutes,
        overtimeExtraMinutes: OVERTIME_EXTRA_MINUTES_PER_DAY,
        minBlockMinutes: MIN_BLOCK_MINUTES,
      },
      (dayOfWeek, slot) => this.scoreSlot(dayOfWeek, slot, heatmapScore),
      reviewCourses.courses,
    );

    const titleById = new Map(tasks.map((t) => [t.id, t.title]));
    const areaById = new Map(
      tasks.map((t) => [
        t.areaId,
        { name: t.area.name, colorHex: t.area.colorHex },
      ]),
    );
    for (const [areaId, area] of reviewCourses.areas)
      areaById.set(areaId, area);
    const planTasks: StudyPlanTask[] = tasks.map((task) => {
      const resolved = resolvedByTaskId.get(task.id);
      const result = output.byTask.get(task.id);
      return {
        taskId: task.id,
        title: task.title,
        areaName: task.area.name,
        areaColorHex: task.area.colorHex,
        // The deadline the plan used (the submission, in a two-phase assignment).
        deadline: workDueKey(task),
        estimateMinutes: resolved?.estimate.minutes ?? 0,
        estimateSource: resolved?.estimate.source ?? 'default',
        loggedMinutes: resolved?.logged ?? 0,
        neededMinutes: resolved?.needed ?? 0,
        plannedMinutes: result?.plannedMinutes ?? 0,
        overtimeMinutes: result?.overtimeMinutes ?? 0,
        shortfallMinutes: result?.shortfallMinutes ?? 0,
      };
    });

    // Only the requested days go in the response (the rest of the horizon served to
    // compute the pace and the capacity).
    const returnedDays = schedulerDays.filter((d) => d.key <= returnEndKey);
    const planDays: StudyPlanDay[] = returnedDays.map((day, index) => {
      const dayResult = output.byDay[index];
      return {
        date: day.key,
        classMinutes: day.classMinutes,
        workMinutes: day.workMinutes,
        studyMinutes: dayResult?.studyMinutes ?? 0,
        reviewMinutes: dayResult?.reviewMinutes ?? 0,
        overtimeMinutes: dayResult?.overtimeMinutes ?? 0,
        freeMinutes: dayResult?.freeMinutes ?? 0,
      };
    });

    // The capacity status only looks at what has to fit within the horizon:
    // farther deadlines still have days to study.
    const horizonEndKey = toDateKey(rangeEnd);
    const inHorizon = planTasks.filter((t) => t.deadline <= horizonEndKey);
    const totals = {
      neededMinutes: inHorizon.reduce((s, t) => s + t.neededMinutes, 0),
      plannedMinutes: inHorizon.reduce((s, t) => s + t.plannedMinutes, 0),
      overtimeMinutes: inHorizon.reduce((s, t) => s + t.overtimeMinutes, 0),
      shortfallMinutes: inHorizon.reduce((s, t) => s + t.shortfallMinutes, 0),
    };

    return {
      horizonDays: days,
      suggestions: output.blocks
        .filter((block) => block.date <= returnEndKey)
        .map((block) => {
          const area = areaById.get(block.areaId);
          const areaName = area?.name ?? '';
          const isReview = block.kind === 'review' || block.taskId === null;
          return {
            date: block.date,
            startMinutes: block.startMinutes,
            endMinutes: block.endMinutes,
            isOvertime: block.isOvertime,
            kind: isReview ? ('review' as const) : ('task' as const),
            taskId: isReview
              ? `review:${block.areaId}`
              : (block.taskId as string),
            taskTitle: isReview
              ? `Review: ${areaName}`
              : (titleById.get(block.taskId as string) ?? ''),
            areaId: block.areaId,
            areaName,
            areaColorHex: area?.colorHex ?? '#8b5cf6',
          };
        }),
      tasks: planTasks.sort(
        (a, b) =>
          a.deadline.localeCompare(b.deadline) ||
          a.title.localeCompare(b.title),
      ),
      days: planDays,
      summary: {
        status: resolveCapacityStatus(totals),
        ...totals,
        availableMinutes: schedulerDays.reduce(
          (sum, day) =>
            sum + Math.min(sumSlots(day.freeSlots), dailyLimitMinutes),
          0,
        ),
        calibrationFactor: estimates.calibrationFactor,
        predictionMethod: estimates.predictionMethod,
      },
      dailyLimitMinutes,
      overtimeExtraMinutes: OVERTIME_EXTRA_MINUTES_PER_DAY,
    };
  }

  /**
   * Real data per course: how much you already studied, how much the
   * tasks you completed usually require (graded and ungraded) and how much is still left
   * on pending ones, with the same estimates as the plan.
   */
  /**
   * "Active" courses for consolidation: those with recent or upcoming
   * academic tasks (non-archived periods). For each one, whether there is
   * an assessment in sight and how many days ago it was last studied.
   */
  private async loadReviewCourses(
    userId: string,
    today: Date,
  ): Promise<{
    courses: ReviewCourse[];
    areas: Map<string, { name: string; colorHex: string }>;
  }> {
    const todayKey = toDateKey(today);
    const nearKey = toDateKey(addUtcDays(today, NEAR_DEADLINE_DAYS));
    const lookback = addUtcDays(today, -LAST_STUDIED_LOOKBACK_DAYS);

    const [academicTasks, sessions] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          userId,
          academicTypeId: { not: null },
          date: {
            gte: addUtcDays(today, -REVIEW_COURSE_PAST_DAYS),
            lte: addUtcDays(today, REVIEW_COURSE_FUTURE_DAYS),
          },
          OR: [{ periodId: null }, { period: { isArchived: false } }],
        },
        select: {
          areaId: true,
          date: true,
          progressStatus: true,
          weightPercentage: true,
          academicType: { select: { isEvent: true } },
          area: { select: { name: true, colorHex: true } },
        },
      }),
      this.prisma.studySession.findMany({
        where: { userId, endedAt: { not: null }, startedAt: { gte: lookback } },
        select: {
          startedAt: true,
          areaId: true,
          task: { select: { areaId: true, deletedAt: true } },
        },
      }),
    ]);

    const areas = new Map<string, { name: string; colorHex: string }>();
    const near = new Set<string>();
    for (const task of academicTasks) {
      areas.set(task.areaId, task.area);
      const key = toDateKey(task.date);
      const graded =
        (task.weightPercentage ?? 0) > 0 || task.academicType?.isEvent === true;
      if (
        graded &&
        task.progressStatus !== 'COMPLETED' &&
        key >= todayKey &&
        key <= nearKey
      ) {
        near.add(task.areaId);
      }
    }

    const lastStudiedKey = new Map<string, string>();
    for (const session of sessions) {
      const areaId =
        session.areaId ??
        (session.task?.deletedAt ? undefined : session.task?.areaId);
      if (!areaId) continue;
      const key = toDateKey(session.startedAt);
      const previous = lastStudiedKey.get(areaId);
      if (!previous || key > previous) lastStudiedKey.set(areaId, key);
    }

    const courses: ReviewCourse[] = [...areas.keys()].map((areaId) => {
      const last = lastStudiedKey.get(areaId);
      return {
        areaId,
        hasNearGradedDeadline: near.has(areaId),
        daysSinceStudied: last
          ? Math.max(
              0,
              Math.round(
                (Date.parse(todayKey) - Date.parse(last)) / MS_PER_DAY,
              ),
            )
          : null,
      };
    });
    return { courses, areas };
  }

  async courses(userId: string): Promise<CourseForecast[]> {
    const pending = await this.prisma.task.findMany({
      where: {
        userId,
        progressStatus: { not: 'COMPLETED' },
        OR: [{ periodId: null }, { period: { isArchived: false } }],
      },
      select: {
        ...ESTIMABLE_TASK_SELECT,
        date: true,
        area: { select: { name: true, colorHex: true } },
      },
    });
    const [history, estimates] = await Promise.all([
      this.loadCourseHistory(userId),
      this.resolveEstimates(userId, pending),
    ]);

    const byArea = new Map<string, CourseForecast>();
    const ensure = (areaId: string, name: string, colorHex: string) => {
      const existing = byArea.get(areaId);
      if (existing) return existing;
      const stats = history.get(areaId);
      const created: CourseForecast = {
        areaId,
        areaName: name,
        areaColorHex: colorHex,
        studiedMinutes: stats?.totalMinutes ?? 0,
        completedTasks: stats?.all.count ?? 0,
        avgMinutesPerCompletedTask: averageOf(stats?.all),
        avgMinutesPerGradedTask: averageOf(stats?.graded),
        pendingTasks: 0,
        remainingMinutes: 0,
        nextDeadline: null,
      };
      byArea.set(areaId, created);
      return created;
    };

    for (const task of pending) {
      const course = ensure(task.areaId, task.area.name, task.area.colorHex);
      const resolved = estimates.byTaskId.get(task.id);
      const deadline = toDateKey(task.date);
      course.pendingTasks += 1;
      course.remainingMinutes += resolved?.needed ?? 0;
      course.studiedMinutes += resolved?.logged ?? 0;
      if (!course.nextDeadline || deadline < course.nextDeadline) {
        course.nextDeadline = deadline;
      }
    }

    // Courses with only completed tasks (nothing pending) also matter.
    if (history.size > 0) {
      const missing = [...history.keys()].filter((id) => !byArea.has(id));
      if (missing.length > 0) {
        const areas = await this.prisma.area.findMany({
          where: { id: { in: missing } },
          select: { id: true, name: true, colorHex: true },
        });
        for (const area of areas) ensure(area.id, area.name, area.colorHex);
      }
    }

    return [...byArea.values()].sort(
      (a, b) => b.studiedMinutes - a.studiedMinutes,
    );
  }

  // Final estimate of each task: manual (corrected by your history),
  // prediction, course average or default table. Shared by the
  // plan and the per-course summary, so the two never diverge.
  // Public so GradeProjectionService uses the SAME estimates as the plan.
  async resolveEstimates(
    userId: string,
    tasks: EstimableTask[],
  ): Promise<{
    byTaskId: Map<string, ResolvedTaskEstimate>;
    calibrationFactor: number | null;
    predictionMethod: PredictionMethod;
  }> {
    const [calibrationFactor, prediction, history] = await Promise.all([
      this.predictionService.getCalibrationFactor(userId),
      // Prediction only for tasks without a manual estimate: the model was trained
      // with estimatedMinutes = 0 in those cases.
      this.predictionService.predictForTasks(
        userId,
        tasks
          .filter((t) => !t.estimatedMinutes)
          .map((t) => ({
            id: t.id,
            taskTypeId: t.taskTypeId,
            areaId: t.areaId,
            difficulty: t.difficulty,
            weightPercentage: t.weightPercentage,
          })),
      ),
      this.loadCourseHistory(userId),
    ]);

    const byTaskId = new Map<string, ResolvedTaskEstimate>(
      tasks.map((task): [string, ResolvedTaskEstimate] => {
        const isGraded = (task.weightPercentage ?? 0) > 0;
        const stats = history.get(task.areaId);
        const bucket = isGraded ? stats?.graded : stats?.ungraded;
        const estimate = resolveEstimate(
          {
            manualMinutes: task.estimatedMinutes,
            predictedMinutes: prediction.minutesByTaskId.get(task.id) ?? null,
            // A single finished task is too noisy to drive the plan.
            courseHistoryMinutes:
              bucket && bucket.count >= MIN_HISTORY_SAMPLES
                ? averageOf(bucket)
                : null,
            difficulty: task.difficulty,
            effort: task.effort,
            isGraded,
          },
          calibrationFactor,
        );
        const logged = sumFocusedSessionMinutes(task.studySessions);
        return [
          task.id,
          {
            estimate,
            logged,
            needed: computeNeededMinutes(estimate.minutes, logged),
          },
        ];
      }),
    );

    return { byTaskId, calibrationFactor, predictionMethod: prediction.method };
  }

  // Real time spent on the COMPLETED tasks of each course, split into
  // graded / ungraded (a midterm does not compare to an exercise).
  // B-34: the time of each task comes summed from Postgres (without loading the
  // nested sessions). No time window on purpose: GET
  // /study-plan/courses shows "studied so far" and the completed tasks
  // per course, which would shrink with a window.
  private async loadCourseHistory(
    userId: string,
  ): Promise<Map<string, CourseHistory>> {
    const done = await this.prisma.task.findMany({
      where: {
        userId,
        progressStatus: 'COMPLETED',
        AND: [hasStudyTimeWhere()],
      },
      select: {
        id: true,
        areaId: true,
        weightPercentage: true,
        recalledStudyMinutes: true,
      },
    });
    const sessionsByTask = await loadAggregatedTaskSessions(
      this.prisma,
      userId,
      done.map((task) => task.id),
    );

    const history = new Map<string, CourseHistory>();
    for (const task of done) {
      const minutes = resolveFocusedStudyMinutes(
        sessionsByTask.get(task.id) ?? [],
        task.recalledStudyMinutes,
      );
      if (minutes <= 0) continue;

      const stats = history.get(task.areaId) ?? emptyHistory();
      const bucket =
        (task.weightPercentage ?? 0) > 0 ? stats.graded : stats.ungraded;
      for (const target of [stats.all, bucket]) {
        target.sum += minutes;
        target.count += 1;
      }
      stats.totalMinutes += minutes;
      history.set(task.areaId, stats);
    }
    return history;
  }

  async updateSettings(userId: string, dto: UpdateStudyPlanSettingsDto) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { dailyStudyLimitMinutes: dto.dailyLimitMinutes },
      select: { dailyStudyLimitMinutes: true },
    });
    return {
      dailyLimitMinutes:
        updated.dailyStudyLimitMinutes ?? DEFAULT_DAILY_STUDY_LIMIT_MINUTES,
    };
  }

  // StudySessionsService.getHeatmap() derives dayOfWeek/hourBucket in Lisbon
  // time (toLisbonWeekdayHour), the same clock as the slot minutes
  // here. It is only a tiebreaker between slots, not a hard limit.
  private scoreSlot(
    dayOfWeek: number,
    slot: Interval,
    heatmapScore: Map<string, number>,
  ): number {
    const midpoint = Math.floor((slot.start + slot.end) / 2);
    const bucket = Math.floor(midpoint / 60 / HOUR_BUCKET_SIZE);
    return heatmapScore.get(`${dayOfWeek}:${bucket}`) ?? 0;
  }
}
