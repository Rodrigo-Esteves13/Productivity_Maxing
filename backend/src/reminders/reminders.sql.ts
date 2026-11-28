import { Prisma, ProgressStatus } from '@prisma/client';

// B-39: already notified tasks are excluded in Postgres. The SentReminder marker is per
// [task, deadline] and Prisma cannot compare a task column with a relation column,
// so the "still no reminder for THIS deadline" filter lives here, with one
// NOT EXISTS per deadline (`date` and `submissionDate`). The remaining filters
// (user preferences, ban, date certainty) stay in the Prisma where.
//
// Always parameterized (Prisma.sql). Prisma stores DateTime as
// timestamp(3) without time zone, in UTC: the instant goes as ISO text and the cast to
// timestamp ignores the "Z", so the comparison is in UTC whatever the time zone
// of the Postgres session.

export interface ReminderWindow {
  gt: Date;
  lte: Date;
}

function utcTimestamp(value: Date): Prisma.Sql {
  return Prisma.sql`${value.toISOString()}::timestamp`;
}

function pendingDeadline(
  column: Prisma.Sql,
  window: ReminderWindow,
): Prisma.Sql {
  return Prisma.sql`(
    ${column} > ${utcTimestamp(window.gt)}
    AND ${column} <= ${utcTimestamp(window.lte)}
    AND NOT EXISTS (
      SELECT 1 FROM "SentReminder" s
      WHERE s."taskId" = t."id" AND s."taskDate" = ${column}
    )
  )`;
}

/**
 * Ids of unfinished tasks with at least one deadline in the window still without
 * a reminder, in sending order (nearest deadline first).
 */
export function pendingReminderTaskIdsSql(
  window: ReminderWindow,
  limit: number,
): Prisma.Sql {
  return Prisma.sql`
    SELECT t."id"
    FROM "Task" t
    WHERE t."progressStatus"::text <> ${ProgressStatus.COMPLETED}
      AND t."deletedAt" IS NULL
      AND (
        ${pendingDeadline(Prisma.sql`t."date"`, window)}
        OR ${pendingDeadline(Prisma.sql`t."submissionDate"`, window)}
      )
    ORDER BY t."date" ASC, t."id" ASC
    LIMIT ${limit}
  `;
}
