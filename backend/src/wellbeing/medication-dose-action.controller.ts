import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SkipCsrf } from '../common/decorators/skip-csrf.decorator';
import { perMinute } from '../common/throttle.util';
import { MedicationsService } from './medications.service';
import { MedicationDoseActionDto } from './dto/medication.dto';
import { DOSE_ACTION_REQUESTS_PER_MINUTE } from './wellbeing.constants';

/**
 * "Tomei" (taken) button of the medication notifications, called by the service
 * worker (public/push-sw.js) without opening the app.
 *
 * Outside WellbeingController on purpose: that one requires a session
 * (JwtAuthGuard) and the SW has no access to the session cookie or the CSRF token.
 * Here the credential is the signed token of the push itself, which only marks ONE
 * intake (see medication-dose-action.token.ts). @SkipCsrf: the request does not use
 * the cookie session, and without the token nothing happens, so there is no CSRF to
 * exploit. Literal route; WellbeingController has no POST medications/:id.
 */
@ApiTags('Wellbeing')
@Controller('wellbeing/medications')
export class MedicationDoseActionController {
  constructor(private readonly medications: MedicationsService) {}

  @Post('dose-action')
  @HttpCode(HttpStatus.OK)
  @SkipCsrf()
  @Throttle(perMinute(DOSE_ACTION_REQUESTS_PER_MINUTE))
  @ApiOperation({
    summary:
      'Marks the single dose bound to a reminder notification token as taken. Idempotent.',
  })
  takeDose(@Body() dto: MedicationDoseActionDto) {
    return this.medications.takeDoseFromAction(dto.token);
  }
}
