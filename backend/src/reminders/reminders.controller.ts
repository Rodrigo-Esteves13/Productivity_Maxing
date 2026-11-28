import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { perMinute } from '../common/throttle.util';
import { SkipCsrf } from '../common/decorators/skip-csrf.decorator';
import { RemindersService } from './reminders.service';
import { SoftDeletePurgeService } from '../soft-delete/soft-delete-purge.service';
import { CronSecretGuard } from './cron-secret.guard';
import { CRON_REQUESTS_PER_MINUTE } from './reminders.constants';

// Called by the .github/workflows/reminders-cron.yml workflow (every 15 minutes, because of
// the medication reminders; the deadline ones are idempotent via SentReminder):
//   curl -X POST -H "x-cron-secret: $CRON_SECRET" https://<api>/internal/reminders/run
// Without CRON_SECRET configured the route "does not exist" (404).
@ApiExcludeController()
@Controller('internal/reminders')
export class RemindersController {
  constructor(
    private readonly remindersService: RemindersService,
    private readonly softDeletePurge: SoftDeletePurgeService,
  ) {}

  @Post('run')
  @HttpCode(200)
  @SkipCsrf()
  @Throttle(perMinute(CRON_REQUESTS_PER_MINUTE))
  @UseGuards(CronSecretGuard)
  async run() {
    const result = await this.remindersService.run();
    // Same 15 minute cron: drops soft-deleted rows past the undo window.
    await this.softDeletePurge.purgeExpired();
    return result;
  }
}
