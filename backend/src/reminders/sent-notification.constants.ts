// Periodic notification types stored in SentNotification.kind. The value is
// persisted: never rename an existing value (old markers would
// stop counting and the notification would go out again).
export const SENT_NOTIFICATION_KIND = {
  DUE_TODAY_DIGEST: 'due-today-digest',
  STREAK_RISK: 'streak-risk',
  MONEY_REMINDER: 'money-reminder',
  BUDGET_TOTAL_WARN: 'budget-total-warn',
  BUDGET_TOTAL_OVER: 'budget-total-over',
  BUDGET_LEISURE_WARN: 'budget-leisure-warn',
  BUDGET_LEISURE_OVER: 'budget-leisure-over',
  ABSENCE_LIMIT: 'absence-limit',
  MONTHLY_DIGEST: 'monthly-digest',
  GRADE_ALMOST_THERE: 'grade-almost-there',
  ACCOUNT_ANNIVERSARY: 'account-anniversary',
} as const;

export type SentNotificationKind =
  (typeof SENT_NOTIFICATION_KIND)[keyof typeof SENT_NOTIFICATION_KIND];

// Markers older than this are deleted by the RemindersService.run
// cleanup. It must exceed the longest period (one month) with slack.
export const SENT_NOTIFICATION_RETENTION_DAYS = 62;

// Prisma codes handled in the claim: P2002 = the marker already exists (another
// send won); P2003 = the user was deleted in the meantime (nothing to send).
export {
  PRISMA_FOREIGN_KEY_VIOLATION,
  PRISMA_UNIQUE_VIOLATION,
} from '../common/prisma-errors';
