import type { DateCertainty } from '@prisma/client';
import { calendarTitle, hasFirmDate } from '../common/task-readiness.util';
import {
  APP_TIME_ZONE,
  MS_PER_DAY,
  MS_PER_MINUTE,
} from '../common/time.constants';
import { OAUTH_HTTP_TIMEOUT_MS } from '../common/http-resilience.constants';
import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { Provider } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertTaskOwned } from '../tasks/task-access';
import { AuthService } from '../auth/auth.service';
import {
  GOOGLE_CALENDAR_API_URL,
  GOOGLE_CALENDAR_APP_SCOPE,
  GOOGLE_CALENDAR_NAME,
  GOOGLE_TOKEN_URL,
} from '../auth/google-oauth.constants';
import { CALENDAR_TIME_ZONE } from './schedule-sync.constants';
import { HTTP_GONE, HTTP_NOT_FOUND } from './http-codes';
import { googleFetch } from './google-fetch.util';

const CALENDAR_SCOPE = GOOGLE_CALENDAR_APP_SCOPE;
// Fallback when the Task has no calendarDurationMinutes set (tasks
// created before this field existed, or that never went through the form with
// the duration picker). The form only collects a start time, never an end
// time. See OptionalInfoFields.tsx.
const DEFAULT_TIMED_EVENT_DURATION_MINUTES = 60;

interface TaskForSync {
  id: string;
  title: string;
  date: Date;
  dateCertainty: DateCertainty;
  submissionDate?: Date | null;
  topics: string | null;
  difficulty: string;
  progressStatus: string;
  referenceLink: string | null;
  weightPercentage: number | null;
  targetGrade: number | null;
  realGrade: number | null;
  googleCalendarEventId: string | null;
  calendarDurationMinutes: number | null;
  area: { name: string } | null;
  taskType: { label: string } | null;
  academicType: { label: string } | null;
}

// "ON_TRACK" -> "On Track". Same idea as formatEnumLabel.ts in the frontend,
// only for the enums (Difficulty, ProgressStatus) that go into the Google
// Calendar event description.
function formatEnumLabel(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);

  // Calendar creation in progress, per user: the sync runs requests in
  // parallel and, without this, two requests failing at the same time would
  // create two calendars.
  private readonly calendarCreations = new Map<string, Promise<string>>();

  constructor(
    private prisma: PrismaService,
    private authService: AuthService,
  ) {}

  /** URL of the events collection of the app calendar. */
  eventsUrl(calendarId: string): string {
    return `${GOOGLE_CALENDAR_API_URL}/calendars/${encodeURIComponent(calendarId)}/events`;
  }

  /**
   * Returns the id of the app secondary calendar for this user, creating it
   * (POST /calendars) on first use. The id is stored on the Google Identity.
   * Never lists or reads existing calendars.
   */
  async getCalendarId(userId: string, accessToken: string): Promise<string> {
    const identity = await this.prisma.identity.findFirst({
      where: { userId, provider: Provider.GOOGLE },
      select: { calendarId: true },
    });
    if (identity?.calendarId) return identity.calendarId;
    return this.createCalendar(userId, accessToken);
  }

  /**
   * Called when Google answers 404 to an event creation: the person deleted
   * the calendar. If another parallel request already replaced it (stored id
   * differs from the one that failed), reuses it.
   */
  async replaceCalendar(
    userId: string,
    accessToken: string,
    staleCalendarId: string,
  ): Promise<string> {
    const identity = await this.prisma.identity.findFirst({
      where: { userId, provider: Provider.GOOGLE },
      select: { calendarId: true },
    });
    if (identity?.calendarId && identity.calendarId !== staleCalendarId) {
      return identity.calendarId;
    }
    return this.createCalendar(userId, accessToken);
  }

  private createCalendar(userId: string, accessToken: string): Promise<string> {
    const inFlight = this.calendarCreations.get(userId);
    if (inFlight) return inFlight;

    const creation = this.requestNewCalendar(userId, accessToken).finally(
      () => {
        this.calendarCreations.delete(userId);
      },
    );
    this.calendarCreations.set(userId, creation);
    return creation;
  }

  private async requestNewCalendar(
    userId: string,
    accessToken: string,
  ): Promise<string> {
    const res = await googleFetch(`${GOOGLE_CALENDAR_API_URL}/calendars`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: GOOGLE_CALENDAR_NAME,
        timeZone: CALENDAR_TIME_ZONE,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      this.logger.error(
        `Google Calendar API (POST /calendars) falhou: ${body}`,
      );
      throw new BadRequestException(
        'Failed to create the Productivity Maxing calendar in Google Calendar.',
      );
    }

    const { id } = (await res.json()) as { id: string };
    await this.prisma.identity.updateMany({
      where: { userId, provider: Provider.GOOGLE },
      data: { calendarId: id },
    });
    return id;
  }

  /**
   * Issue #34: used by the frontend to decide whether to show the sync button
   * (Dashboard) or the "Connect" CTA (Profile). "Connected" requires both
   * conditions: there is a stored refreshToken AND the consent really included
   * the Calendar scope. A Google Identity with only email/profile (e.g. SSO
   * done before Phase 4) is not enough.
   */
  async getStatus(userId: string): Promise<{ connected: boolean }> {
    const identity = await this.prisma.identity.findFirst({
      where: { userId, provider: Provider.GOOGLE },
      select: { scope: true, refreshToken: true },
    });

    const connected =
      !!identity?.refreshToken && !!identity.scope?.includes(CALENDAR_SCOPE);

    return { connected };
  }

  /**
   * Exchanges the stored refresh_token (encrypted in the DB) for a valid
   * access_token, directly at the Google OAuth2 endpoint, without an SDK, as
   * the rest of the project already does for the other providers.
   */
  private async getValidAccessToken(userId: string): Promise<string> {
    const tokens = await this.authService.getDecryptedProviderTokens(
      userId,
      Provider.GOOGLE,
    );

    if (!tokens?.refreshToken) {
      throw new BadRequestException(
        'Google Calendar not connected. Connect it from your profile settings first.',
      );
    }

    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID as string,
        // GOOGLE_CLIENT_SECRET is enforced at boot by assertRequiredEnvVars()
        // in main.ts - no silent '' fallback here anymore.
        client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
        refresh_token: tokens.refreshToken,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
    });

    if (!res.ok) {
      const body = await res.text();
      this.logger.error(`Google token refresh failed: ${body}`);
      throw new BadRequestException(
        'Could not refresh Google Calendar access. Try reconnecting your account.',
      );
    }

    const data = (await res.json()) as { access_token: string };
    return data.access_token;
  }

  /** Valid access token for other services of the module (e.g. schedule
   * sync). Keeps getValidAccessToken private, with a single entry point for
   * the refresh. */
  getAccessToken(userId: string): Promise<string> {
    return this.getValidAccessToken(userId);
  }

  // Gathers all the information that also appears on the frontend "Task Details"
  // screen (TaskDetailView.tsx), so that the Google Calendar event is not
  // poorer than the app itself. Each line is only included if the field
  // really has a value, as there.
  private buildDescription(task: TaskForSync): string | undefined {
    const lines: string[] = [];

    if (task.area?.name) lines.push(`Area: ${task.area.name}`);
    if (task.taskType?.label) lines.push(`Type: ${task.taskType.label}`);
    if (task.academicType?.label) {
      lines.push(`Academic Type: ${task.academicType.label}`);
    }
    // Two phases: the event is the presentation, the submission goes here.
    if (task.submissionDate && hasFirmDate(task.dateCertainty)) {
      lines.push(`Hand in: ${this.toDateOnlyString(task.submissionDate)}`);
    }
    lines.push(`Difficulty: ${formatEnumLabel(task.difficulty)}`);
    lines.push(`Status: ${formatEnumLabel(task.progressStatus)}`);
    if (task.topics) lines.push(`Topics: ${task.topics}`);
    if (task.weightPercentage != null) {
      lines.push(`Weight: ${task.weightPercentage}%`);
    }
    if (task.targetGrade != null)
      lines.push(`Target Grade: ${task.targetGrade}`);
    if (task.realGrade != null) lines.push(`Real Grade: ${task.realGrade}`);
    if (task.referenceLink) lines.push(`Reference Link: ${task.referenceLink}`);

    return lines.length ? lines.join('\n') : undefined;
  }

  private toGoogleEvent(task: TaskForSync) {
    // The form only collects a time optionally (see TitleDateAreaFields.tsx
    // + "time" field next to the Calendar checkbox in OptionalInfoFields).
    // When no time is given, the frontend stores the Task at exactly
    // midnight UTC, so that is the signal we use here to decide between
    // an "all-day" event (no time, e.g. a generic submission/deadline) and an
    // event with a real time (e.g. a swimming class at 18h every
    // week). A Task genuinely scheduled for 00:00 also ends up
    // all-day: accepted edge case, nobody schedules anything for
    // midnight sharp on purpose.
    const date = new Date(task.date);
    const hasTime =
      date.getUTCHours() !== 0 ||
      date.getUTCMinutes() !== 0 ||
      date.getUTCSeconds() !== 0;
    const description = this.buildDescription(task);

    if (hasTime) {
      const durationMinutes =
        task.calendarDurationMinutes ?? DEFAULT_TIMED_EVENT_DURATION_MINUTES;
      const end = new Date(date.getTime() + durationMinutes * MS_PER_MINUTE);
      return {
        summary: calendarTitle(task.title, task.dateCertainty),
        description,
        start: { dateTime: date.toISOString(), timeZone: APP_TIME_ZONE },
        end: { dateTime: end.toISOString(), timeZone: APP_TIME_ZONE },
      };
    }

    // Google Calendar "all-day" format: start/end use `date` (not
    // `dateTime`) in YYYY-MM-DD, and `end.date` is EXCLUSIVE, so it is
    // always start + 1 day, even for a single day event.
    const startDate = this.toDateOnlyString(date);
    const endDate = this.toDateOnlyString(
      new Date(date.getTime() + MS_PER_DAY),
    );

    return {
      summary: calendarTitle(task.title, task.dateCertainty),
      description,
      start: { date: startDate },
      end: { date: endDate },
    };
  }

  /** Formats a Date as YYYY-MM-DD, using the UTC components. The Task is
   * stored as midnight UTC of the chosen day, so reading in UTC (instead of
   * the process local timezone) is what returns the correct day regardless
   * of where the backend is running. */
  private toDateOnlyString(date: Date): string {
    return date.toISOString().split('T')[0];
  }

  /** Syncs the user task with Google Calendar and stores the eventId. */
  async syncTask(
    userId: string,
    taskId: string,
  ): Promise<{ googleCalendarEventId: string }> {
    const task = await assertTaskOwned(this.prisma, userId, taskId, {
      include: { area: true, taskType: true, academicType: true },
    });
    const googleCalendarEventId = await this.upsertEventForTask(userId, task);
    await this.prisma.task.updateMany({
      where: { id: taskId, userId },
      data: { googleCalendarEventId },
    });
    return { googleCalendarEventId };
  }

  /** Deletes the task event in Google Calendar and clears the eventId. */
  async unsyncTask(
    userId: string,
    taskId: string,
  ): Promise<{ googleCalendarEventId: null }> {
    const task = await assertTaskOwned(this.prisma, userId, taskId, {
      select: { googleCalendarEventId: true },
    });
    if (task.googleCalendarEventId) {
      await this.deleteEventForTask(userId, task.googleCalendarEventId);
      await this.prisma.task.updateMany({
        where: { id: taskId, userId },
        data: { googleCalendarEventId: null },
      });
    }
    return { googleCalendarEventId: null };
  }

  /**
   * Issues #35/#36/#37: creates (POST) or updates (PATCH) the event in Google
   * Calendar depending on whether the Task already has a googleCalendarEventId.
   * Returns the eventId. The caller (CalendarController) is responsible for
   * saving it on the Task.
   */
  async upsertEventForTask(userId: string, task: TaskForSync): Promise<string> {
    const accessToken = await this.getValidAccessToken(userId);
    const payload = this.toGoogleEvent(task);
    let calendarId = await this.getCalendarId(userId, accessToken);

    // Update: PATCH the existing event. 404/410 = the event (or the whole
    // calendar) no longer exists, or it is an old event created in the
    // primary calendar with the previous scope, which we can no longer
    // touch. In any of these cases, carry on to create a new one.
    if (task.googleCalendarEventId) {
      const res = await this.sendEvent(
        'PATCH',
        `${this.eventsUrl(calendarId)}/${task.googleCalendarEventId}`,
        accessToken,
        payload,
      );
      if (res.ok) return ((await res.json()) as { id: string }).id;
      if (res.status !== HTTP_NOT_FOUND && res.status !== HTTP_GONE) {
        await this.failSync('PATCH', res);
      }
    }

    let res = await this.sendEvent(
      'POST',
      this.eventsUrl(calendarId),
      accessToken,
      payload,
    );

    // 404 on creation = the person deleted the "Productivity Maxing" calendar.
    if (res.status === HTTP_NOT_FOUND) {
      calendarId = await this.replaceCalendar(userId, accessToken, calendarId);
      res = await this.sendEvent(
        'POST',
        this.eventsUrl(calendarId),
        accessToken,
        payload,
      );
    }

    if (!res.ok) await this.failSync('POST', res);

    const data = (await res.json()) as { id: string };
    return data.id;
  }

  private sendEvent(
    method: 'POST' | 'PATCH',
    url: string,
    accessToken: string,
    payload: unknown,
  ): Promise<Response> {
    return googleFetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  }

  private async failSync(method: string, res: Response): Promise<never> {
    const body = await res.text();
    this.logger.error(`Google Calendar API (${method}) falhou: ${body}`);
    throw new BadRequestException('Failed to sync task with Google Calendar.');
  }

  /** Removes the event from Google Calendar ("unsync" button on Dashboard). */
  async deleteEventForTask(
    userId: string,
    googleCalendarEventId: string,
  ): Promise<void> {
    const accessToken = await this.getValidAccessToken(userId);
    const calendarId = await this.getCalendarId(userId, accessToken);

    const res = await googleFetch(
      `${this.eventsUrl(calendarId)}/${googleCalendarEventId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    // 404/410 = the event no longer exists on the Google side (e.g. deleted by
    // hand by the person, or created in the primary calendar with the previous
    // scope). It is not an error, it only confirms what we already wanted.
    if (!res.ok && res.status !== HTTP_NOT_FOUND && res.status !== HTTP_GONE) {
      const body = await res.text();
      this.logger.error(`Google Calendar API (DELETE) falhou: ${body}`);
      throw new BadRequestException(
        'Failed to remove event from Google Calendar.',
      );
    }
  }
}
