import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { FEEDBACK_USER_REPLY_MAX_LENGTH } from '../feedback.constants';
import { UserReplyFeedbackDto } from './create-feedback.dto';

const isValid = (message: unknown) =>
  validateSync(plainToInstance(UserReplyFeedbackDto, { message })).length === 0;

describe('UserReplyFeedbackDto', () => {
  it('accepts a short answer and the maximum length', () => {
    expect(isValid('ok')).toBe(true);
    expect(isValid('a'.repeat(FEEDBACK_USER_REPLY_MAX_LENGTH))).toBe(true);
  });

  it('rejects blank, too long and non-text values', () => {
    expect(isValid('   ')).toBe(false);
    expect(isValid('a'.repeat(FEEDBACK_USER_REPLY_MAX_LENGTH + 1))).toBe(false);
    expect(isValid(undefined)).toBe(false);
    expect(isValid(42)).toBe(false);
  });
});
