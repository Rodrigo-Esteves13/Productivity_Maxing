import { FIRM_DATE_WHERE } from '../common/task-readiness.util';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { PushService } from '../push/push.service';
import { PadsService } from '../pads/pads.service';
import { MedicationsService } from '../wellbeing/medications.service';
import { PersonalNotesService } from '../personal-notes/personal-notes.service';
import { AbsenceLimitRemindersService } from './absence-limit-reminders.service';
import { StreakRiskRemindersService } from './streak-risk-reminders.service';
import { AccountAnniversaryRemindersService } from './account-anniversary-reminders.service';
import { GradeAlmostThereRemindersService } from './grade-almost-there-reminders.service';
import { DueTodayRemindersService } from './due-today-reminders.service';
import { MoneyRemindersService } from './money-reminders.service';
import { BudgetAlertRemindersService } from './budget-alert-reminders.service';
import { MonthlyDigestService } from './monthly-digest.service';
import { SentNotificationService } from './sent-notification.service';
import { SENT_NOTIFICATION_RETENTION_DAYS } from './sent-notification.constants';
import { getFrontendUrl } from '../config/app.config';
import { deleteStaleUserSessions } from '../auth/services/user-sessions.service';
import { getLisbonNow, toDateKey } from '../common/date-key.util';
import { lisbonWallClockToUtc } from '../calendar/feed/ics-feed.builder';
import {
  deadlineEmailText,
  fillMailTemplate,
  MAIL_DATE_LOCALE,
  resolveMailLanguage,
} from '../mail/mail-messages';
import { MS_PER_HOUR } from '../common/time.constants';
import {
  pendingReminderTaskIdsSql,
  type ReminderWindow,
} from './reminders.sql';

// Task with a time: notifies 24h before. Day-only task: notifies on the morning of the
// previous day (09:00, Lisbon time), since "24h before midnight" would be at 00:00.
const TIMED_LEAD_MS = 24 * MS_PER_HOUR;
const DATE_ONLY_REMINDER_MINUTES = 9 * 60;
// Only looks at tasks whose reminder can already go out: the earliest is 24h before
// (task with a time); that of a day-only task goes out even later (15-16h before).
// The margin covers cron delay.
const LOOKAHEAD_MARGIN_MS = MS_PER_HOUR;
export const LOOKAHEAD_MS = TIMED_LEAD_MS + LOOKAHEAD_MARGIN_MS;
// Tasks read per batch and maximum batches per run. Already notified ones are excluded
// in SQL (B-39, see reminders.sql.ts), so the cap only counts tasks that
// still need a reminder.
export const TASKS_PAGE_SIZE = 1000;
const MAX_TASK_PAGES = 10;

const REMINDER_TASK_SELECT = {
  id: true,
  title: true,
  date: true,
  submissionDate: true,
  userId: true,
  area: { select: { name: true } },
  user: {
    select: {
      email: true,
      quietHoursStart: true,
      quietHoursEnd: true,
      deadlineEmailReminders: true,
      deadlinePushReminders: true,
      // App language (that of the push subscriptions), for the email.
      pushSubscriptions: {
        select: { lang: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  },
  sentReminders: { select: { taskDate: true } },
} satisfies Prisma.TaskSelect;
type ReminderTask = Prisma.TaskGetPayload<{
  select: typeof REMINDER_TASK_SELECT;
}>;

export interface ReminderRunResult {
  usersEmailed: number;
  usersPushed: number;
  remindersSent: number;
  // Users notified of medication doses in this run.
  medicationUsersPushed: number;
  // Personal note reminders sent in this run.
  personalRemindersSent: number;
  // Users notified that they are close to the absence limit (weekly).
  absenceLimitUsersPushed: number;
  // Users notified that their study streak is at risk (daily).
  streakRiskUsersPushed: number;
  // Users who received the morning summary "N tasks for today" (daily).
  dueTodayUsersPushed: number;
  // Users notified of subscriptions about to renew / debts to collect (daily).
  moneyUsersPushed: number;
  // Users notified that the monthly budget reached 80% / 100%.
  budgetUsersPushed: number;
  // Users notified that a course is almost fully assessed (daily).
  almostThereUsersPushed: number;
  // Users notified of an account anniversary milestone (daily).
  anniversaryUsersPushed: number;
  // Users who received the monthly summary by email (1st of the month).
  monthlyDigestSent: number;
  expiredPadsDeleted: number;
  // Expired/revoked device sessions deleted in this run.
  staleSessionsDeleted: number;
  // Old periodic notification markers deleted in this run.
  sentNotificationsPurged: number;
}

// One push notification per user per run: the first (nearest) task
// in the text and "and N more" for the rest.
const PUSH_KEY_BY_GROUP_SIZE = (count: number) =>
  count === 1 ? 'deadlineSoon' : 'deadlinesSoon';
const TASKS_PATH = '/tasks';

// Runs on request from the cron (see RemindersController), with no scheduler inside
// the app (Render may sleep/duplicate instances; an external Cron Job
// calling the endpoint every hour is more reliable and needs no deps).
@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);
  // run() execution in progress (single-flight).
  private inFlight: Promise<ReminderRunResult> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly pushService: PushService,
    private readonly medicationsService: MedicationsService,
    private readonly padsService: PadsService,
    private readonly personalNotesService: PersonalNotesService,
    private readonly absenceLimitReminders: AbsenceLimitRemindersService,
    private readonly streakRiskReminders: StreakRiskRemindersService,
    private readonly dueTodayReminders: DueTodayRemindersService,
    private readonly moneyReminders: MoneyRemindersService,
    private readonly budgetAlertReminders: BudgetAlertRemindersService,
    private readonly monthlyDigest: MonthlyDigestService,
    private readonly sentNotifications: SentNotificationService,
    private readonly gradeAlmostThere: GradeAlmostThereRemindersService,
    private readonly accountAnniversary: AccountAnniversaryRemindersService,
  ) {}

  /**
   * Single-flight: a cron request that arrives while another run is still
   * in progress (late cron firing twice, GitHub retry) receives the
   * same promise instead of running again on top and repeating notifications.
   */
  run(now = new Date()): Promise<ReminderRunResult> {
    if (this.inFlight) return this.inFlight;
    const run = this.runOnce(now).finally(() => {
      this.inFlight = null;
    });
    this.inFlight = run;
    return run;
  }

  private async runOnce(now: Date): Promise<ReminderRunResult> {
    const window = { gt: now, lte: new Date(now.getTime() + LOOKAHEAD_MS) };
    const tasks = await this.loadCandidateTasks(window);

    const nowMinutes = getLisbonNow().nowMinutes;
    // One reminder per deadline: the presentation (`date`) and, for a two-phase
    // assignment, the submission. SentReminder is per [task, day], so each of
    // the two goes out on its own day without clashing.
    const inWindow = (d: Date | null): d is Date =>
      d !== null && d > window.gt && d <= window.lte;
    const dues = tasks.flatMap((task) =>
      [task.date, task.submissionDate]
        .filter(inWindow)
        .map((due) => ({ ...task, due })),
    );
    const byUser = new Map<string, typeof dues>();

    for (const task of dues) {
      const dateMs = task.due.getTime();
      const alreadySent = task.sentReminders.some(
        (r) => r.taskDate.getTime() === dateMs,
      );
      if (alreadySent) continue;
      if (this.remindAt(task.due).getTime() > now.getTime()) continue;
      if (this.isQuietHour(task.user, nowMinutes)) continue;

      const list = byUser.get(task.userId) ?? [];
      list.push(task);
      byUser.set(task.userId, list);
    }

    const result: ReminderRunResult = {
      usersEmailed: 0,
      usersPushed: 0,
      remindersSent: 0,
      medicationUsersPushed: 0,
      personalRemindersSent: 0,
      absenceLimitUsersPushed: 0,
      streakRiskUsersPushed: 0,
      dueTodayUsersPushed: 0,
      moneyUsersPushed: 0,
      budgetUsersPushed: 0,
      almostThereUsersPushed: 0,
      anniversaryUsersPushed: 0,
      monthlyDigestSent: 0,
      expiredPadsDeleted: 0,
      staleSessionsDeleted: 0,
      sentNotificationsPurged: 0,
    };
    const tasksLink = `${getFrontendUrl()}${TASKS_PATH}`;

    for (const [userId, userTasks] of byUser) {
      const { user } = userTasks[0];
      const lang = resolveMailLanguage((user.pushSubscriptions ?? [])[0]?.lang);
      const emailed =
        user.deadlineEmailReminders &&
        (await this.mailService.sendDeadlineReminderEmail(
          user.email,
          userTasks.map((t) => ({
            title: t.title,
            areaName: t.area?.name ?? null,
            dueLabel: this.dueLabel(t.due, now, lang),
          })),
          tasksLink,
          lang,
        ));
      const pushed =
        user.deadlinePushReminders &&
        (await this.pushService.notifyUser(
          userId,
          PUSH_KEY_BY_GROUP_SIZE(userTasks.length),
          {
            title: userTasks[0].title,
            count: userTasks.length - 1,
            url: TASKS_PATH,
          },
        )) > 0;
      if (emailed) result.usersEmailed += 1;
      if (pushed) result.usersPushed += 1;
      // It is enough for one channel to have reached the user to not repeat the reminder.
      // If none did (SMTP down, no devices), it tries again
      // on the next run.
      if (!emailed && !pushed) continue;

      await this.prisma.sentReminder.createMany({
        data: userTasks.map((t) => ({ taskId: t.id, taskDate: t.due })),
        skipDuplicates: true,
      });
      result.remindersSent += userTasks.length;
    }

    // A failure in medication reminders must not block the deadline ones (and
    // vice versa: those have already run).
    try {
      result.medicationUsersPushed =
        await this.medicationsService.sendDueReminders();
    } catch (error) {
      this.logger.warn(
        `Medication reminders failed: ${(error as Error).message}`,
      );
    }

    try {
      result.personalRemindersSent =
        await this.personalNotesService.sendDueReminders(now);
    } catch (error) {
      this.logger.warn(
        `Personal reminders failed: ${(error as Error).message}`,
      );
    }

    try {
      result.absenceLimitUsersPushed =
        await this.absenceLimitReminders.sendWeeklyReminders();
    } catch (error) {
      this.logger.warn(
        `Absence limit notification failed: ${(error as Error).message}`,
      );
    }

    try {
      result.streakRiskUsersPushed =
        await this.streakRiskReminders.sendReminders();
    } catch (error) {
      this.logger.warn(
        `Streak at risk notification failed: ${(error as Error).message}`,
      );
    }

    try {
      result.dueTodayUsersPushed = await this.dueTodayReminders.sendReminders();
    } catch (error) {
      this.logger.warn(`Daily summary failed: ${(error as Error).message}`);
    }

    try {
      result.moneyUsersPushed = await this.moneyReminders.sendReminders();
    } catch (error) {
      this.logger.warn(
        `Money notification failed: ${(error as Error).message}`,
      );
    }

    try {
      result.budgetUsersPushed =
        await this.budgetAlertReminders.sendReminders();
    } catch (error) {
      this.logger.warn(
        `Budget notification failed: ${(error as Error).message}`,
      );
    }

    try {
      result.almostThereUsersPushed =
        await this.gradeAlmostThere.sendReminders();
    } catch (error) {
      this.logger.warn(
        `Almost there notification failed: ${(error as Error).message}`,
      );
    }

    try {
      result.anniversaryUsersPushed =
        await this.accountAnniversary.sendReminders();
    } catch (error) {
      this.logger.warn(
        `Anniversary notification failed: ${(error as Error).message}`,
      );
    }

    try {
      result.monthlyDigestSent = await this.monthlyDigest.sendDigests();
    } catch (error) {
      this.logger.warn(`Monthly summary failed: ${(error as Error).message}`);
    }

    // Cleanup of pads with no edits for 90 days; a failure here does not stop the
    // reminders (already sent above).
    try {
      result.expiredPadsDeleted = await this.padsService.deleteExpired(now);
    } catch (error) {
      this.logger.warn(
        `Expired pads cleanup failed: ${(error as Error).message}`,
      );
    }

    // Device sessions with an expired refresh token or revoked days ago
    // (see deleteStaleUserSessions): the table does not grow forever.
    try {
      result.staleSessionsDeleted = await deleteStaleUserSessions(
        this.prisma,
        now,
      );
    } catch (error) {
      this.logger.warn(
        `Expired sessions cleanup failed: ${(error as Error).message}`,
      );
    }

    // Periodic notification markers (SentNotification) already outside any
    // active period: the table does not grow forever.
    try {
      result.sentNotificationsPurged =
        await this.sentNotifications.purgeOlderThan(
          SENT_NOTIFICATION_RETENTION_DAYS,
          now,
        );
    } catch (error) {
      this.logger.warn(
        `Notification markers cleanup failed: ${(error as Error).message}`,
      );
    }

    this.logger.log(
      `Reminders: ${result.remindersSent} tasks, ${result.usersEmailed} by email, ${result.usersPushed} by push`,
    );
    return result;
  }

  /**
   * Tasks with a deadline in the window and still without a reminder (B-39). First
   * Postgres returns only the pending ids (the NOT EXISTS on SentReminder, see
   * reminders.sql.ts); then Prisma reads the data in batches, with the same
   * filters as always. Already notified ones never leave the DB.
   */
  private async loadCandidateTasks(
    window: ReminderWindow,
  ): Promise<ReminderTask[]> {
    const pending = await this.prisma.$queryRaw<{ id: string }[]>(
      pendingReminderTaskIdsSql(window, TASKS_PAGE_SIZE * MAX_TASK_PAGES),
    );
    const ids = pending.map((row) => row.id);
    const tasks: ReminderTask[] = [];
    for (let start = 0; start < ids.length; start += TASKS_PAGE_SIZE) {
      const rows = await this.prisma.task.findMany({
        where: {
          id: { in: ids.slice(start, start + TASKS_PAGE_SIZE) },
          progressStatus: { not: 'COMPLETED' },
          // The submission of a two-phase assignment also has a reminder.
          OR: [{ date: window }, { submissionDate: window }],
          // An unscheduled/surprise date is only a guess: "1 day left" would be lying.
          ...FIRM_DATE_WHERE,
          user: {
            OR: [
              { deadlineEmailReminders: true },
              { deadlinePushReminders: true },
            ],
            status: { not: UserStatus.BANNED },
          },
        },
        select: REMINDER_TASK_SELECT,
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
      });
      tasks.push(...rows);
    }
    return tasks;
  }

  private isDateOnly(date: Date): boolean {
    return (
      date.getUTCHours() === 0 &&
      date.getUTCMinutes() === 0 &&
      date.getUTCSeconds() === 0
    );
  }

  /** Instant from which the reminder can go out. */
  private remindAt(date: Date): Date {
    if (!this.isDateOnly(date)) return new Date(date.getTime() - TIMED_LEAD_MS);
    const dayBefore = new Date(date.getTime() - 24 * MS_PER_HOUR);
    return lisbonWallClockToUtc(
      toDateKey(dayBefore),
      DATE_ONLY_REMINDER_MINUTES,
    );
  }

  private dueLabel(date: Date, now: Date, lang = 'en'): string {
    const text = deadlineEmailText(lang);
    if (this.isDateOnly(date)) {
      const formatted = new Intl.DateTimeFormat(
        MAIL_DATE_LOCALE[resolveMailLanguage(lang)],
        { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' },
      ).format(date);
      return fillMailTemplate(text.dueOn, { date: formatted });
    }
    const hours = Math.max(
      1,
      Math.round((date.getTime() - now.getTime()) / MS_PER_HOUR),
    );
    return fillMailTemplate(text.dueInHours, { hours });
  }

  private isQuietHour(
    user: { quietHoursStart: number | null; quietHoursEnd: number | null },
    nowMinutes: number,
  ): boolean {
    const { quietHoursStart: start, quietHoursEnd: end } = user;
    // They only count when both are set (see comment in the schema).
    if (start === null || end === null || start === end) return false;
    return start < end
      ? nowMinutes >= start && nowMinutes < end
      : nowMinutes >= start || nowMinutes < end; // window that crosses midnight
  }
}
