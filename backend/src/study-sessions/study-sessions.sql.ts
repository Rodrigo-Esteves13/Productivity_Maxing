import { Prisma } from '@prisma/client';
import { APP_TIME_ZONE } from '../common/time.constants';

// Study session aggregations done in Postgres (B-33/S-17): previously
// each request read ALL finished sessions of the user and summed them in JS.
// Always parameterized (Prisma.sql) and always filtered by userId.
//
// Prisma stores DateTime as timestamp(3) without time zone, in UTC. To get the
// Lisbon clock (with daylight saving) Postgres is first told that the
// value is UTC and then it is converted to APP_TIME_ZONE: the same as
// Intl.DateTimeFormat with timeZone did in JS (toLisbonWeekdayHour,
// toLisbonDateKey).
const DB_STORAGE_TIME_ZONE = 'UTC';

// to_char format identical to the app day keys (YYYY-MM-DD).
const SQL_DATE_KEY_FORMAT = 'YYYY-MM-DD';

export function lisbonWallClock(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`((${column} AT TIME ZONE ${DB_STORAGE_TIME_ZONE}::text) AT TIME ZONE ${APP_TIME_ZONE}::text)`;
}

// Session duration in seconds, never negative (like the Math.max(0, ...)
// per session of the old code).
const POSITIVE_SECONDS = Prisma.sql`GREATEST(EXTRACT(EPOCH FROM (s."endedAt" - s."startedAt")), 0)`;

export interface WeekdayHourRow {
  dayOfWeek: number; // 0=Sunday..6=Saturday, Lisbon time
  hour: number; // 0-23, Lisbon time
  totalSeconds: number;
  sessionCount: number;
}

/** Finished sessions per weekday x start hour (Lisbon). */
export function weekdayHourTotalsSql(userId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT EXTRACT(DOW FROM l."localStart")::int AS "dayOfWeek",
           EXTRACT(HOUR FROM l."localStart")::int AS "hour",
           SUM(l."seconds")::float8 AS "totalSeconds",
           COUNT(*)::int AS "sessionCount"
    FROM (
      SELECT ${lisbonWallClock(Prisma.sql`s."startedAt"`)} AS "localStart",
             ${POSITIVE_SECONDS} AS "seconds"
      FROM "StudySession" s
      WHERE s."userId" = ${userId} AND s."endedAt" IS NOT NULL
    ) l
    GROUP BY 1, 2`;
}

export interface AreaTotalRow {
  areaId: string | null;
  areaName: string | null;
  areaColorHex: string | null;
  totalSeconds: number;
  sessionCount: number;
}

/**
 * Finished sessions per Area. The Area of a session is its own, otherwise the
 * task's (COALESCE, same as `session.area ?? session.task?.area`). Sessions
 * with neither all go in the group with areaId null.
 */
export function areaTotalsSql(userId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT a."id" AS "areaId",
           a."name" AS "areaName",
           a."colorHex" AS "areaColorHex",
           SUM(${POSITIVE_SECONDS})::float8 AS "totalSeconds",
           COUNT(*)::int AS "sessionCount"
    FROM "StudySession" s
    LEFT JOIN "Task" t ON t."id" = s."taskId" AND t."deletedAt" IS NULL
    LEFT JOIN "Area" a ON a."id" = COALESCE(s."areaId", t."areaId")
    WHERE s."userId" = ${userId} AND s."endedAt" IS NOT NULL
    GROUP BY a."id", a."name", a."colorHex"`;
}

export interface ActiveDayRow {
  dayKey: string; // YYYY-MM-DD in Lisbon
}

/** Distinct Lisbon days with at least one finished session, in order. */
export function activeLisbonDaysSql(userId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT DISTINCT to_char(${lisbonWallClock(Prisma.sql`s."startedAt"`)}, ${SQL_DATE_KEY_FORMAT}::text) AS "dayKey"
    FROM "StudySession" s
    WHERE s."userId" = ${userId} AND s."endedAt" IS NOT NULL
    ORDER BY "dayKey" ASC`;
}
