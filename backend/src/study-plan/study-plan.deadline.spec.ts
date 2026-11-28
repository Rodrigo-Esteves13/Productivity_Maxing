// The services StudyPlanService injects pull in ESM dependencies that jest
// does not transform; only the pure function matters here.
jest.mock('../push/push.service', () => ({ PushService: class {} }));

import { DateCertainty } from '@prisma/client';
import { planningDeadlineKey } from './study-plan.service';

const today = new Date('2026-11-01T00:00:00.000Z');
const presentation = new Date('2026-11-20T00:00:00.000Z');

describe('planningDeadlineKey', () => {
  it('in a two-phase assignment plans up to the submission', () => {
    expect(
      planningDeadlineKey(
        {
          date: presentation,
          dateCertainty: DateCertainty.EXACT,
          submissionDate: new Date('2026-11-18T00:00:00.000Z'),
        },
        today,
      ),
    ).toBe('2026-11-18');
  });

  it('without a submission (or with an unscheduled date) uses the task date', () => {
    expect(
      planningDeadlineKey(
        { date: presentation, dateCertainty: DateCertainty.EXACT },
        today,
      ),
    ).toBe('2026-11-20');
    expect(
      planningDeadlineKey(
        {
          date: presentation,
          dateCertainty: DateCertainty.UNKNOWN,
          submissionDate: new Date('2026-11-18T00:00:00.000Z'),
        },
        today,
      ),
    ).toBe('2026-11-20');
  });
});
