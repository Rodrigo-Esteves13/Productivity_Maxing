// scripts/backfill-academic-periods.ts
//
// Run this AFTER `prisma migrate dev --name add_academic_programs_and_periods`
// and BEFORE making Task.periodId mandatory in the schema.
//
// For each user without activePeriodId yet: creates a "Geral" AcademicProgram +
// a default AcademicPeriod, links all of that user's Tasks (that do
// not have a periodId yet) to that period, and marks it as the active dashboard.
//
// Idempotent: a user who already has activePeriodId set is skipped, so
// this script can be run several times (e.g. new deploy) without duplicating
// programs.
//
// Run with: npx ts-node scripts/backfill-academic-periods.ts

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany({
    where: { activePeriodId: null },
    select: { id: true, createdAt: true },
  });

  console.log(`Processing ${users.length} user(s) without an active period...`);

  let migrated = 0;
  for (const user of users) {
    try {
      await prisma.$transaction(async (tx) => {
        // Oldest date among the user's tasks (fallback: registration
        // date). Area is global (no userId/createdAt), so this cannot
        // be derived from the user's Areas.
        const earliestTask = await tx.task.findFirst({
          where: { userId: user.id },
          orderBy: { date: 'asc' },
          select: { date: true },
        });
        const startDate = earliestTask?.date ?? user.createdAt;

        const program = await tx.academicProgram.create({
          data: { userId: user.id, name: 'Geral' },
        });

        const period = await tx.academicPeriod.create({
          data: {
            programId: program.id,
            name: 'Before organization by period',
            startDate,
          },
        });

        // Only tasks that have no period yet (avoids reassigning anything on a
        // second run of the script).
        await tx.task.updateMany({
          where: { userId: user.id, periodId: null },
          data: { periodId: period.id },
        });

        await tx.user.update({
          where: { id: user.id },
          data: { activeProgramId: program.id, activePeriodId: period.id },
        });
      });
      migrated++;
    } catch (err) {
      // One user failing must not stop the others: log it and carry
      // on, run the script again at the end to catch the ones that
      // were missed (it is idempotent).
      console.error(`Failed for user ${user.id}:`, err);
    }
  }

  console.log(`Done: ${migrated}/${users.length} user(s) migrated.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
