import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MedicationsService } from '../wellbeing/medications.service';

// Environment variable to disable the internal scheduler (e.g. when there are
// several API instances and only one should send). Enabled by default.
export const MEDICATION_SCHEDULER_DISABLED_ENV =
  'MEDICATION_SCHEDULER_DISABLED';

/**
 * Backup for medication reminders inside the process itself. The external
 * cron (docs/adr/0006) fails frequently: a dose only counts as "on
 * time" during MEDICATION_REMINDER_WINDOW_MINUTES, so a single
 * missed morning trigger means no notification that day. This runs
 * every minute. It is idempotent: MedicationsService claims each dose
 * (remindedAt, conditional in the DB) BEFORE sending and is single-flight, so
 * the external cron, this one and other instances never send the same notification twice.
 * The same applies to the second notification (followUpRemindedAt), which only
 * arrives on time because this runs every minute.
 */
@Injectable()
export class MedicationReminderSchedulerService {
  private readonly logger = new Logger(MedicationReminderSchedulerService.name);
  private running = false;

  constructor(private readonly medications: MedicationsService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<number> {
    if (process.env[MEDICATION_SCHEDULER_DISABLED_ENV] === 'true') return 0;
    // No overlap: a slow run does not start another on top.
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.medications.sendDueReminders();
    } catch (error) {
      this.logger.error(
        `Medication reminders (internal scheduler) failed: ${(error as Error).message}`,
      );
      return 0;
    } finally {
      this.running = false;
    }
  }
}
