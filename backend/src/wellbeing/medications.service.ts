import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { MedicationSchedule, Prisma, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PushService, type PushNotifyOptions } from '../push/push.service';
import { MedicationDoseActionTokenService } from './medication-dose-action.token';
import {
  addUtcDays,
  diffUtcDays,
  getLisbonNow,
  parseDateKey,
} from '../common/date-key.util';
import { MS_PER_MINUTE } from '../common/time.constants';
import {
  CreateMedicationDto,
  MedicationDoseDto,
  UpdateMedicationDto,
} from './dto/medication.dto';
import { MedicationDisclaimerService } from './medication-disclaimer.service';
import {
  MAX_INTAKE_PAST_DAYS,
  MAX_MEDICATIONS_PER_USER,
  MEDICATION_FOLLOW_UP_DELAY_MINUTES,
  MEDICATION_PATH,
  MEDICATION_REMINDER_WINDOW_MINUTES,
  MINUTES_PER_DAY,
} from './wellbeing.constants';
import { isUniqueViolation } from '../common/prisma-errors';

const MEDICATION_SELECT = {
  id: true,
  name: true,
  dosage: true,
  times: true,
  remindersEnabled: true,
  active: true,
  schedule: true,
} as const;

export interface MedicationView {
  id: string;
  name: string;
  dosage: string | null;
  times: number[];
  remindersEnabled: boolean;
  active: boolean;
  schedule: MedicationSchedule;
}

// Response of the "Tomei" button: never carries intake or medication data.
export interface DoseActionResult {
  status: 'taken' | 'already-taken';
}

export interface MedicationDaySlot {
  medicationId: string;
  name: string;
  dosage: string | null;
  slotMinutes: number;
  taken: boolean;
}

interface DueDose {
  medicationId: string;
  name: string;
  slotMinutes: number;
}

// Dose to notify with the (Lisbon) day it belongs to: near midnight
// it may be yesterday's intake.
interface DatedDueDose extends DueDose {
  date: Date;
}

// How this run took hold of the intake: created the row, or marked the row of
// an "unmark". Tells how to undo the claim if the push does not arrive.
type ClaimKind = 'created' | 'updated';

interface ClaimedDose extends DatedDueDose {
  how: ClaimKind;
}

// Key of an intake, always with the owner (userId).
function slotWhere(userId: string, d: DatedDueDose) {
  return {
    userId,
    medicationId: d.medicationId,
    date: d.date,
    slotMinutes: d.slotMinutes,
  };
}

// Times without duplicates and in order: the same minute twice would be the
// same intake (and the dose unique would not allow marking both).
function normalizeTimes(times: number[]): number[] {
  return [...new Set(times)].sort((a, b) => a - b);
}

// "As needed" has no times; daily needs at least one.
function timesFor(schedule: MedicationSchedule, times: number[]): number[] {
  if (schedule === MedicationSchedule.AS_NEEDED) return [];
  const normalized = normalizeTimes(times);
  if (normalized.length === 0) {
    throw new BadRequestException(
      'Add at least one time for a daily medication.',
    );
  }
  return normalized;
}

// Intakes to notify now: the time has passed, less than
// MEDICATION_REMINDER_WINDOW_MINUTES ago, and the dose has not been notified or
// taken yet (`doses` only brings those). For yesterday's intakes, `nowMinutes` comes
// with MINUTES_PER_DAY added.
export function findDueDoses(
  medications: {
    id: string;
    name: string;
    times: number[];
    doses: { slotMinutes: number }[];
  }[],
  nowMinutes: number,
): DueDose[] {
  return medications.flatMap((m) => {
    const handled = new Set(m.doses.map((d) => d.slotMinutes));
    return m.times
      .filter((slot) => {
        const late = nowMinutes - slot;
        return (
          late >= 0 &&
          late <= MEDICATION_REMINDER_WINDOW_MINUTES &&
          !handled.has(slot)
        );
      })
      .map((slotMinutes) => ({
        medicationId: m.id,
        name: m.name,
        slotMinutes,
      }));
  });
}

// Intakes to re-notify now (second and last notice): notified at least
// MEDICATION_FOLLOW_UP_DELAY_MINUTES ago, still not taken, no second notice, and
// still within MEDICATION_REMINDER_WINDOW_MINUTES after the scheduled time.
// `doses` brings the day's rows; `nowMinutes` as in findDueDoses.
export function findFollowUpDoses(
  medications: {
    id: string;
    name: string;
    times: number[];
    doses: {
      slotMinutes: number;
      takenAt: Date | null;
      remindedAt: Date | null;
      followUpRemindedAt: Date | null;
    }[];
  }[],
  nowMinutes: number,
  now: Date,
): DueDose[] {
  const delayMs = MEDICATION_FOLLOW_UP_DELAY_MINUTES * MS_PER_MINUTE;
  return medications.flatMap((m) =>
    m.doses
      .filter((d) => {
        const late = nowMinutes - d.slotMinutes;
        return (
          m.times.includes(d.slotMinutes) &&
          d.takenAt === null &&
          d.followUpRemindedAt === null &&
          d.remindedAt !== null &&
          now.getTime() - d.remindedAt.getTime() >= delayMs &&
          late >= 0 &&
          late <= MEDICATION_REMINDER_WINDOW_MINUTES
        );
      })
      .map((d) => ({
        medicationId: m.id,
        name: m.name,
        slotMinutes: d.slotMinutes,
      })),
  );
}

export type ReminderSlotState =
  'taken' | 'reminded' | 'due' | 'upcoming' | 'missed';

export interface ReminderSlotStatus {
  slotMinutes: number;
  state: ReminderSlotState;
  remindedAt: string | null;
  followUpRemindedAt: string | null;
  takenAt: string | null;
}

export interface MedicationReminderStatus {
  medicationId: string;
  slots: ReminderSlotStatus[];
}

export interface MedicationReminderStatusView {
  windowMinutes: number;
  medications: MedicationReminderStatus[];
}

// State of each of today's intakes for the diagnostics screen. `doses` must only
// bring today's rows. The window is inclusive: exactly WINDOW minutes
// later is still "due".
export function computeReminderSlotStates(
  times: number[],
  doses: {
    slotMinutes: number;
    takenAt: Date | null;
    remindedAt: Date | null;
    followUpRemindedAt?: Date | null;
  }[],
  nowMinutes: number,
): ReminderSlotStatus[] {
  const bySlot = new Map(doses.map((d) => [d.slotMinutes, d]));
  return [...times]
    .sort((a, b) => a - b)
    .map((slotMinutes) => {
      const dose = bySlot.get(slotMinutes);
      const takenAt = dose?.takenAt ?? null;
      const remindedAt = dose?.remindedAt ?? null;
      const followUpRemindedAt = dose?.followUpRemindedAt ?? null;
      const late = nowMinutes - slotMinutes;
      let state: ReminderSlotState;
      if (takenAt) state = 'taken';
      else if (remindedAt) state = 'reminded';
      else if (late < 0) state = 'upcoming';
      else if (late <= MEDICATION_REMINDER_WINDOW_MINUTES) state = 'due';
      else state = 'missed';
      return {
        slotMinutes,
        state,
        remindedAt: remindedAt ? remindedAt.toISOString() : null,
        followUpRemindedAt: followUpRemindedAt
          ? followUpRemindedAt.toISOString()
          : null,
        takenAt: takenAt ? takenAt.toISOString() : null,
      };
    });
}

// Medication reminders and intake logging. Not medical advice.
@Injectable()
export class MedicationsService {
  private readonly logger = new Logger(MedicationsService.name);
  // sendDueReminders run in progress (single-flight).
  private reminderRun: Promise<number> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly disclaimer: MedicationDisclaimerService,
    // No dependencies of its own: the default value serves the tests that
    // build the service by hand; at runtime Nest injects the provider.
    private readonly doseActions: MedicationDoseActionTokenService = new MedicationDoseActionTokenService(),
  ) {}

  list(userId: string): Promise<MedicationView[]> {
    return this.prisma.medication.findMany({
      where: { userId },
      select: MEDICATION_SELECT,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
  }

  async create(
    userId: string,
    dto: CreateMedicationDto,
  ): Promise<MedicationView> {
    await this.disclaimer.assertAccepted(userId);
    const count = await this.prisma.medication.count({ where: { userId } });
    if (count >= MAX_MEDICATIONS_PER_USER) {
      throw new BadRequestException(
        `You can store at most ${MAX_MEDICATIONS_PER_USER} medications.`,
      );
    }
    const schedule = dto.schedule ?? MedicationSchedule.DAILY;
    return this.prisma.medication.create({
      data: {
        userId,
        name: dto.name.trim(),
        dosage: dto.dosage?.trim() || null,
        schedule,
        times: timesFor(schedule, dto.times ?? []),
        remindersEnabled:
          schedule === MedicationSchedule.DAILY &&
          (dto.remindersEnabled ?? true),
      },
      select: MEDICATION_SELECT,
    });
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateMedicationDto,
  ): Promise<MedicationView> {
    const current = await this.prisma.medication.findFirst({
      where: { id, userId },
      select: { schedule: true, times: true },
    });
    if (!current) throw this.notFound();
    const schedule = dto.schedule ?? current.schedule;
    const data: Prisma.MedicationUpdateManyMutationInput = {
      ...(dto.name !== undefined && { name: dto.name.trim() }),
      ...(dto.dosage !== undefined && { dosage: dto.dosage.trim() || null }),
      ...((dto.times !== undefined || dto.schedule !== undefined) && {
        schedule,
        times: timesFor(schedule, dto.times ?? current.times),
      }),
      ...(schedule === MedicationSchedule.AS_NEEDED && {
        remindersEnabled: false,
      }),
      ...(dto.remindersEnabled !== undefined &&
        schedule === MedicationSchedule.DAILY && {
          remindersEnabled: dto.remindersEnabled,
        }),
      ...(dto.active !== undefined && { active: dto.active }),
    };
    const { count } = await this.prisma.medication.updateMany({
      where: { id, userId },
      data,
    });
    if (count === 0) throw this.notFound();
    const row = await this.prisma.medication.findFirst({
      where: { id, userId },
      select: MEDICATION_SELECT,
    });
    if (!row) throw this.notFound();
    return row;
  }

  async remove(userId: string, id: string): Promise<void> {
    // deleteMany with userId: another user's id is "does not exist".
    const { count } = await this.prisma.medication.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw this.notFound();
  }

  // Checklist of a day: each intake of each active medication, and whether it was done.
  async day(userId: string, dateKey?: string): Promise<MedicationDaySlot[]> {
    const date = dateKey ? parseDateKey(dateKey) : getLisbonNow().today;
    const [medications, doses] = await Promise.all([
      this.prisma.medication.findMany({
        where: { userId, active: true, schedule: MedicationSchedule.DAILY },
        select: { id: true, name: true, dosage: true, times: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.medicationDose.findMany({
        where: { userId, date, takenAt: { not: null } },
        select: { medicationId: true, slotMinutes: true },
      }),
    ]);
    const taken = new Set(
      doses.map((d) => `${d.medicationId}:${d.slotMinutes}`),
    );
    return medications
      .flatMap((m) =>
        m.times.map((slotMinutes) => ({
          medicationId: m.id,
          name: m.name,
          dosage: m.dosage,
          slotMinutes,
          taken: taken.has(`${m.id}:${slotMinutes}`),
        })),
      )
      .sort(
        (a, b) => a.slotMinutes - b.slotMinutes || a.name.localeCompare(b.name),
      );
  }

  // Diagnostics of today's reminders: only the user's own, only
  // daily medications that are active and have the reminder on.
  async reminderStatus(userId: string): Promise<MedicationReminderStatusView> {
    const { today, nowMinutes } = getLisbonNow();
    const medications = await this.prisma.medication.findMany({
      where: {
        userId,
        active: true,
        remindersEnabled: true,
        schedule: MedicationSchedule.DAILY,
      },
      select: {
        id: true,
        times: true,
        doses: {
          where: { userId, date: today },
          select: {
            slotMinutes: true,
            takenAt: true,
            remindedAt: true,
            followUpRemindedAt: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    return {
      windowMinutes: MEDICATION_REMINDER_WINDOW_MINUTES,
      medications: medications.map((m) => ({
        medicationId: m.id,
        slots: computeReminderSlotStates(m.times, m.doses, nowMinutes),
      })),
    };
  }

  async setDose(
    userId: string,
    medicationId: string,
    dto: MedicationDoseDto,
  ): Promise<void> {
    const medication = await this.prisma.medication.findFirst({
      where: { id: medicationId, userId },
      select: { times: true },
    });
    if (!medication) throw this.notFound();
    if (!medication.times.includes(dto.slotMinutes)) {
      throw new BadRequestException(
        'That time is not one of the doses of this medication.',
      );
    }
    const date = parseDateKey(dto.date);
    // A past day can be marked (forgot to log it), but not a future
    // or very old day.
    const daysAgo = diffUtcDays(date, getLisbonNow().today);
    if (
      Number.isNaN(daysAgo) ||
      daysAgo < 0 ||
      daysAgo > MAX_INTAKE_PAST_DAYS
    ) {
      throw new BadRequestException(
        `The day must be in the last ${MAX_INTAKE_PAST_DAYS} days and not in the future.`,
      );
    }
    const takenAt = dto.taken ? new Date() : null;
    await this.prisma.medicationDose.upsert({
      where: {
        medicationId_date_slotMinutes: {
          medicationId,
          date,
          slotMinutes: dto.slotMinutes,
        },
      },
      create: {
        userId,
        medicationId,
        date,
        slotMinutes: dto.slotMinutes,
        takenAt,
      },
      update: { takenAt },
    });
  }

  /**
   * Called by the reminders cron (RemindersService.run) and by the internal
   * scheduler (MedicationReminderSchedulerService). One push per user with
   * the intakes to notify now, and another (at most one per intake) with the
   * already notified intakes still not taken (see findFollowUpDoses). Returns
   * how many pushes reached at least one device.
   *
   * Single-flight: if a run is already active in this process, returns the same
   * promise (cron and scheduler never run on top of each other). Across
   * instances, what prevents double sending is the claim on each intake (see
   * claimSlot).
   */
  sendDueReminders(): Promise<number> {
    if (this.reminderRun) return this.reminderRun;
    const run = this.runDueReminders().finally(() => {
      this.reminderRun = null;
    });
    this.reminderRun = run;
    return run;
  }

  private async runDueReminders(): Promise<number> {
    const { today, nowMinutes } = getLisbonNow();
    // The cron runs every 15 min (and GitHub is late): a 23:50 intake
    // only becomes "on time" after midnight. In the first hour of the day
    // we also review yesterday's intakes, with yesterday's clock (+1440).
    const passes = [{ date: today, nowMinutes }];
    if (nowMinutes < MEDICATION_REMINDER_WINDOW_MINUTES) {
      passes.push({
        date: addUtcDays(today, -1),
        nowMinutes: nowMinutes + MINUTES_PER_DAY,
      });
    }

    const now = new Date();
    const dueByUser = new Map<string, DatedDueDose[]>();
    const followUpByUser = new Map<string, DatedDueDose[]>();
    const add = (
      map: Map<string, DatedDueDose[]>,
      userId: string,
      doses: DatedDueDose[],
    ) => {
      if (doses.length === 0) return;
      map.set(userId, [...(map.get(userId) ?? []), ...doses]);
    };
    for (const pass of passes) {
      const medications = await this.findReminderCandidates(pass.date);
      for (const m of medications) {
        const dated = (d: DueDose): DatedDueDose => ({ ...d, date: pass.date });
        add(dueByUser, m.userId, findDueDoses([m], pass.nowMinutes).map(dated));
        add(
          followUpByUser,
          m.userId,
          findFollowUpDoses([m], pass.nowMinutes, now).map(dated),
        );
      }
    }

    let usersPushed = 0;
    for (const [userId, due] of dueByUser) {
      // Claim before sending: only notifies the intakes that THIS run marked.
      // Another run (external cron, scheduler, another instance) that read the
      // same intakes loses the claim and does not send.
      const remindedAt = new Date();
      const claimed: ClaimedDose[] = [];
      try {
        for (const d of due) {
          const how = await this.claimSlot(userId, d, remindedAt);
          if (how) claimed.push({ ...d, how });
        }
      } catch (error) {
        // Partial claims without a push: undo them so the next run notifies.
        await this.releaseClaims(userId, claimed, remindedAt);
        throw error;
      }
      if (claimed.length === 0) continue;
      // Without the medication name: the notification shows on the lock screen
      // and the name is health data. The text reminds to confirm it has not been
      // taken yet, to avoid a double intake.
      const medicationCount = new Set(claimed.map((d) => d.medicationId)).size;
      let delivered = 0;
      try {
        delivered = await this.pushService.notifyUser(
          userId,
          medicationCount === 1 ? 'medicationDue' : 'medicationsDue',
          { url: MEDICATION_PATH, ...this.doseActionFor(userId, claimed) },
        );
      } finally {
        // No device with push: releases the claim, retries on the next run.
        if (delivered === 0) {
          await this.releaseClaims(userId, claimed, remindedAt);
        }
      }
      if (delivered > 0) usersPushed += 1;
    }
    let followUpsPushed = 0;
    for (const [userId, due] of followUpByUser) {
      if (await this.sendFollowUp(userId, due)) followUpsPushed += 1;
    }
    if (usersPushed > 0) {
      this.logger.log(`Medication: ${usersPushed} users notified`);
    }
    if (followUpsPushed > 0) {
      this.logger.log(`Medication: ${followUpsPushed} users notified again`);
    }
    return usersPushed + followUpsPushed;
  }

  /**
   * Second notice for a user. Same pattern as the first: claim of each
   * intake (followUpRemindedAt, conditional updateMany: notified, not taken and
   * without a second notice), push only with what THIS run claimed, and if no
   * device received it, releases the claim so the next run can retry.
   * Returns true if the push reached any device.
   */
  private async sendFollowUp(
    userId: string,
    due: DatedDueDose[],
  ): Promise<boolean> {
    const followUpRemindedAt = new Date();
    const claimed: DatedDueDose[] = [];
    try {
      for (const d of due) {
        const { count } = await this.prisma.medicationDose.updateMany({
          where: {
            ...slotWhere(userId, d),
            takenAt: null,
            remindedAt: { not: null },
            followUpRemindedAt: null,
          },
          data: { followUpRemindedAt },
        });
        if (count > 0) claimed.push(d);
      }
    } catch (error) {
      await this.releaseFollowUps(userId, claimed, followUpRemindedAt);
      throw error;
    }
    if (claimed.length === 0) return false;
    // Without the medication name, like the first notice (lock screen).
    let delivered = 0;
    try {
      delivered = await this.pushService.notifyUser(
        userId,
        'medicationFollowUp',
        { url: MEDICATION_PATH, ...this.doseActionFor(userId, claimed) },
      );
    } finally {
      if (delivered === 0) {
        await this.releaseFollowUps(userId, claimed, followUpRemindedAt);
      }
    }
    return delivered > 0;
  }

  // Undoes only the second notice claimed by this run.
  private async releaseFollowUps(
    userId: string,
    claimed: DatedDueDose[],
    followUpRemindedAt: Date,
  ) {
    for (const d of claimed) {
      try {
        await this.prisma.medicationDose.updateMany({
          where: { ...slotWhere(userId, d), takenAt: null, followUpRemindedAt },
          data: { followUpRemindedAt: null },
        });
      } catch (error) {
        // Without releasing, the intake only misses the second notice (never doubled).
        this.logger.warn(
          `Medication: failed to release a second notice (${
            error instanceof Error ? error.name : 'erro'
          })`,
        );
      }
    }
  }

  // Medications with reminders and the doses of that day that already count as
  // handled. A row with takenAt and remindedAt null (marked and unmarked
  // before the time) does NOT cancel the reminder. Already notified rows are also
  // used to pick the second notice (findFollowUpDoses).
  private findReminderCandidates(date: Date) {
    return this.prisma.medication.findMany({
      where: {
        active: true,
        remindersEnabled: true,
        schedule: MedicationSchedule.DAILY,
        // Without a device with push there is never a notice: without this the same user was
        // reviewed (and the claim made and undone) every minute.
        user: {
          status: { not: UserStatus.BANNED },
          pushSubscriptions: { some: {} },
        },
      },
      select: {
        id: true,
        userId: true,
        name: true,
        times: true,
        doses: {
          where: {
            date,
            OR: [{ takenAt: { not: null } }, { remindedAt: { not: null } }],
          },
          select: {
            slotMinutes: true,
            takenAt: true,
            remindedAt: true,
            followUpRemindedAt: true,
          },
        },
      },
    });
  }

  /**
   * Marks an intake as notified only if nobody has handled it yet. Atomic in the DB:
   * - row from an "unmark" (takenAt and remindedAt null): conditional
   *   updateMany; remindedAt must be stored, otherwise the same reminder
   *   would repeat on every run during the window;
   * - no row: create; if another run created it first (or the user marked
   *   the intake meanwhile), the unique [medicationId, date, slotMinutes] gives P2002
   *   and this run does not notify.
   * An already taken intake (takenAt) is never claimed.
   */
  private async claimSlot(
    userId: string,
    d: DatedDueDose,
    remindedAt: Date,
  ): Promise<ClaimKind | null> {
    const slot = {
      userId,
      medicationId: d.medicationId,
      date: d.date,
      slotMinutes: d.slotMinutes,
    };
    const { count } = await this.prisma.medicationDose.updateMany({
      where: { ...slot, takenAt: null, remindedAt: null },
      data: { remindedAt },
    });
    if (count > 0) return 'updated';
    try {
      await this.prisma.medicationDose.create({
        data: { ...slot, remindedAt },
      });
      return 'created';
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  // Undoes only this run's claim (same remindedAt and still not taken):
  // the created row is deleted, the one from an "unmark" goes back to remindedAt null.
  private async releaseClaims(
    userId: string,
    claimed: ClaimedDose[],
    remindedAt: Date,
  ) {
    for (const d of claimed) {
      const where = {
        userId,
        medicationId: d.medicationId,
        date: d.date,
        slotMinutes: d.slotMinutes,
        takenAt: null,
        remindedAt,
      };
      try {
        if (d.how === 'created') {
          await this.prisma.medicationDose.deleteMany({ where });
        } else {
          await this.prisma.medicationDose.updateMany({
            where,
            data: { remindedAt: null },
          });
        }
      } catch (error) {
        // Without releasing, the intake just stays unnotified (never doubled).
        this.logger.warn(
          `Medication: failed to release a claim (${
            error instanceof Error ? error.name : 'erro'
          })`,
        );
      }
    }
  }

  /**
   * "Tomei" (taken) button of the push: only when the notice is for ONE intake (no
   * ambiguity about what to mark). Several intakes in the same notice (medicationsDue,
   * or two times of the same medication) get no button: open the app and choose.
   * A signing failure never blocks the reminder, it only removes the button.
   */
  private doseActionFor(
    userId: string,
    claimed: DatedDueDose[],
  ): Pick<PushNotifyOptions, 'doseAction'> {
    if (claimed.length !== 1) return {};
    const [dose] = claimed;
    try {
      const token = this.doseActions.issue({
        userId,
        medicationId: dose.medicationId,
        date: dose.date,
        slotMinutes: dose.slotMinutes,
      });
      return { doseAction: { token } };
    } catch (error) {
      this.logger.warn(
        `Medication: no "Tomei" button (${
          error instanceof Error ? error.name : 'erro'
        })`,
      );
      return {};
    }
  }

  /**
   * POST /wellbeing/medications/dose-action (notification "Tomei" button).
   * The token is the only credential: it states owner, medication, day and time.
   * Never receives a userId from outside. Marks only that intake as taken:
   * - invalid or expired token, wrong type, or intake that no longer exists
   *   (medication deleted/of another user, time changed) -> generic 401;
   * - intake already taken or token already used -> 200 without writing anything.
   */
  async takeDoseFromAction(token: string): Promise<DoseActionResult> {
    const claims = this.doseActions.verify(token);
    if (!claims) throw this.invalidDoseAction();
    if (this.doseActions.wasConsumed(claims)) {
      return { status: 'already-taken' };
    }
    const medication = await this.prisma.medication.findFirst({
      where: {
        id: claims.medicationId,
        userId: claims.userId,
        schedule: MedicationSchedule.DAILY,
        user: { status: { not: UserStatus.BANNED } },
      },
      select: { times: true },
    });
    if (!medication || !medication.times.includes(claims.slotMinutes)) {
      throw this.invalidDoseAction();
    }
    const slot = {
      userId: claims.userId,
      medicationId: claims.medicationId,
      date: parseDateKey(claims.dateKey),
      slotMinutes: claims.slotMinutes,
    };
    const status = await this.markSlotTaken(slot);
    this.doseActions.markConsumed(claims);
    return { status };
  }

  // Marks the intake only if not taken yet (never changes an old takenAt).
  private async markSlotTaken(slot: {
    userId: string;
    medicationId: string;
    date: Date;
    slotMinutes: number;
  }): Promise<DoseActionResult['status']> {
    const takenAt = new Date();
    const setTaken = () =>
      this.prisma.medicationDose.updateMany({
        where: { ...slot, takenAt: null },
        data: { takenAt },
      });
    if ((await setTaken()).count > 0) return 'taken';
    try {
      await this.prisma.medicationDose.create({ data: { ...slot, takenAt } });
      return 'taken';
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // The row already exists: either it was already taken, or it was just created.
      return (await setTaken()).count > 0 ? 'taken' : 'already-taken';
    }
  }

  private invalidDoseAction(): UnauthorizedException {
    return new UnauthorizedException(
      'This reminder action is no longer valid. Open the app to mark the dose.',
    );
  }

  private notFound(): NotFoundException {
    return new NotFoundException(
      `Medication not found or you don't have access.`,
    );
  }
}
