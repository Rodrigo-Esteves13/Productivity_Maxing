import { calendarTitle, hasFirmDate } from '../../common/task-readiness.util';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ScheduleService } from '../../schedule/schedule.service';
import { WorkShiftsService } from '../../work-shifts/work-shifts.service';
import { StudyPlanService } from '../../study-plan/study-plan.service';
import {
  addUtcDays,
  getLisbonNow,
  toDateKey,
} from '../../common/date-key.util';
import { buildDesiredEvents } from '../schedule-sync.builder';
import { ItineraryService } from '../../schedule/itinerary.service';
import { flattenItinerary } from '../../schedule/itinerary.builder';
import {
  buildIcsFeed,
  lisbonWallClockToUtc,
  type FeedEvent,
} from './ics-feed.builder';
import { MS_PER_MINUTE } from '../../common/time.constants';

// Feed window: a bit of the past (so the current week is complete) and
// ~2 months ahead. 7 + 55 = 62 days, the maximum that the shifts
// expandRange accepts (MAX_RANGE_DAYS).
const PAST_DAYS = 7;
const FUTURE_DAYS = 54;
// The study plan is only computed for a few days (more is noise and costly).
const STUDY_PLAN_DAYS = 14;
// Tasks without a time: the app stores "day" as midnight UTC.
const DEFAULT_TASK_MINUTES = 60;
// Calendar clients repeat the request hourly or more often; this in-memory
// cache avoids redoing ~6 queries if the same link is requested in a burst.
const FEED_CACHE_TTL_MS = 60_000;

interface CachedFeed {
  expiresAt: number;
  body: string;
}

// What the feed includes. 'all' = everything (classes, shifts, trips, study
// and tasks); 'tasks' = only task deadlines, for those who do not want the
// timetable duplicated in the calendar. Comes from the URL (?only=tasks),
// never from the DB.
export const FEED_SCOPES = ['all', 'tasks'] as const;
export type FeedScope = (typeof FEED_SCOPES)[number];

export function parseFeedScope(value: unknown): FeedScope {
  return FEED_SCOPES.find((scope) => scope === value) ?? 'all';
}

export interface CalendarFeedStatus {
  enabled: boolean;
  token: string | null;
}

@Injectable()
export class CalendarFeedService {
  private readonly logger = new Logger(CalendarFeedService.name);
  private readonly cache = new Map<string, CachedFeed>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduleService: ScheduleService,
    private readonly workShiftsService: WorkShiftsService,
    private readonly studyPlanService: StudyPlanService,
    private readonly itineraryService: ItineraryService,
  ) {}

  // -------------------------------------------------------------- management

  async getStatus(userId: string): Promise<CalendarFeedStatus> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { calendarFeedToken: true },
    });
    return {
      enabled: user.calendarFeedToken !== null,
      token: user.calendarFeedToken,
    };
  }

  /** Creates the link, or ROTATES it (the old one stops working immediately). */
  async enableOrRotate(userId: string): Promise<CalendarFeedStatus> {
    const previous = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { calendarFeedToken: true },
    });
    const token = randomBytes(32).toString('hex');
    await this.prisma.user.update({
      where: { id: userId },
      data: { calendarFeedToken: token },
    });
    if (previous.calendarFeedToken) {
      this.forgetToken(previous.calendarFeedToken);
    }
    return { enabled: true, token };
  }

  async disable(userId: string): Promise<CalendarFeedStatus> {
    const previous = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { calendarFeedToken: true },
    });
    await this.prisma.user.update({
      where: { id: userId },
      data: { calendarFeedToken: null },
    });
    if (previous.calendarFeedToken) {
      this.forgetToken(previous.calendarFeedToken);
    }
    return { enabled: false, token: null };
  }

  // -------------------------------------------------------------- public feed

  /**
   * .ics text for a token. 404 (never 401/403) for an unknown or revoked
   * token or a blocked account: does not confirm to anyone that an "almost
   * right" token existed.
   */
  async buildFeedForToken(
    token: string,
    scope: FeedScope = 'all',
  ): Promise<string> {
    // Valid tokens are always 64 hex. Rejects junk without touching the DB.
    if (!/^[0-9a-f]{64}$/.test(token)) throw new NotFoundException();

    const cacheKey = `${token}:${scope}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.body;

    const user = await this.prisma.user.findUnique({
      where: { calendarFeedToken: token },
      select: { id: true, status: true },
    });
    if (!user || user.status === UserStatus.BANNED) {
      throw new NotFoundException();
    }

    const { today } = getLisbonNow();
    const rangeStart = addUtcDays(today, -PAST_DAYS);
    const rangeEnd = addUtcDays(today, FUTURE_DAYS);

    const [events, tasks] = await Promise.all([
      scope === 'tasks'
        ? Promise.resolve<FeedEvent[]>([])
        : this.buildScheduleEvents(user.id, rangeStart, rangeEnd),
      this.prisma.task.findMany({
        where: {
          userId: user.id,
          progressStatus: { not: 'COMPLETED' },
          date: { gte: rangeStart, lte: rangeEnd },
        },
        select: {
          id: true,
          title: true,
          date: true,
          dateCertainty: true,
          submissionDate: true,
          topics: true,
          calendarDurationMinutes: true,
          area: { select: { name: true } },
        },
        orderBy: { date: 'asc' },
      }),
    ]);

    for (const task of tasks) {
      const description = [
        task.area?.name ? `Area: ${task.area.name}` : null,
        task.topics ? `Topics: ${task.topics}` : null,
      ]
        .filter((line): line is string => line !== null)
        .join('\n');

      const isDateOnly =
        task.date.getUTCHours() === 0 &&
        task.date.getUTCMinutes() === 0 &&
        task.date.getUTCSeconds() === 0;

      const base = {
        uid: `task:${task.id}@productivitymaxing`,
        title: calendarTitle(task.title, task.dateCertainty),
        description: description || null,
        category: 'task',
      };

      if (isDateOnly) {
        events.push({ ...base, allDayDate: toDateKey(task.date) });
      } else {
        const minutes = task.calendarDurationMinutes ?? DEFAULT_TASK_MINUTES;
        events.push({
          ...base,
          start: task.date,
          end: new Date(task.date.getTime() + minutes * MS_PER_MINUTE),
        });
      }

      // Two-phase work: the submission is a separate day in the calendar.
      if (
        task.submissionDate &&
        hasFirmDate(task.dateCertainty) &&
        task.submissionDate >= rangeStart
      ) {
        events.push({
          uid: `task-handin:${task.id}@productivitymaxing`,
          title: `Hand in: ${task.title}`,
          description: description || null,
          category: 'task',
          allDayDate: toDateKey(task.submissionDate),
        });
      }
    }

    const body = buildIcsFeed(events, { calendarName: 'Productivity Maxing' });
    this.cache.set(cacheKey, {
      body,
      expiresAt: Date.now() + FEED_CACHE_TTL_MS,
    });
    this.pruneCache();
    return body;
  }

  // Classes, shifts, trips and study blocks (everything except tasks).
  private async buildScheduleEvents(
    userId: string,
    rangeStart: Date,
    rangeEnd: Date,
  ): Promise<FeedEvent[]> {
    const [classes, shifts, plan] = await Promise.all([
      this.scheduleService.findRange(userId, rangeStart, rangeEnd),
      this.workShiftsService.expandRange(
        userId,
        toDateKey(rangeStart),
        toDateKey(rangeEnd),
      ),
      this.studyPlanService.generate(userId, STUDY_PLAN_DAYS),
    ]);

    // Trips use the same itinerary as the sync, but only with already stored
    // times: the feed is public (requested by the calendars) and never generates
    // costs at Google.
    const travel = flattenItinerary(
      await this.itineraryService.buildRange(
        userId,
        classes.map((c) => ({
          id: c.id,
          date: toDateKey(c.date),
          startMinutes: c.startMinutes,
          endMinutes: c.endMinutes,
        })),
        shifts,
        { allowLookups: false },
      ),
    );

    // Reuses the SAME builder as the Google Calendar sync: classes,
    // trips, shifts and study blocks look the same in both places.
    const desired = buildDesiredEvents({
      classes: classes.map((c) => ({
        id: c.id,
        date: toDateKey(c.date),
        startMinutes: c.startMinutes,
        endMinutes: c.endMinutes,
        subject: c.subject,
        location: c.location,
        professor: c.professor,
      })),
      shifts,
      study: plan.suggestions,
      travel,
    });

    return desired.map((d) => ({
      // The sourceKey has ":", valid in a UID; the domain avoids collisions with
      // other subscribed calendars.
      uid: `${d.sourceKey}@productivitymaxing`,
      title: d.title,
      description: d.description,
      location: d.location,
      category: d.kind,
      start: lisbonWallClockToUtc(d.date, d.startMinutes),
      end: lisbonWallClockToUtc(d.date, d.endMinutes),
    }));
  }

  // A revoked token stops being served right away, in all variants (?only=).
  private forgetToken(token: string): void {
    for (const scope of FEED_SCOPES) this.cache.delete(`${token}:${scope}`);
  }

  private pruneCache(): void {
    if (this.cache.size < 200) return;
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
  }
}
