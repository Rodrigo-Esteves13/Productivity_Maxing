-- DropIndex
DROP INDEX "ClassOccurrence_userId_idx";

-- DropIndex
DROP INDEX "Commitment_userId_idx";

-- DropIndex
DROP INDEX "FinanceAccount_userId_idx";

-- DropIndex
DROP INDEX "FinanceGoal_userId_idx";

-- DropIndex
DROP INDEX "FinanceHolding_userId_idx";

-- DropIndex
DROP INDEX "StudySession_userId_idx";

-- DropIndex
DROP INDEX "Task_userId_idx";

-- DropIndex
DROP INDEX "TurmaLinkedArea_turmaId_idx";

-- DropIndex
DROP INDEX "TurmaPack_turmaId_idx";

-- DropIndex
DROP INDEX "WorkShift_userId_idx";

-- CreateIndex
CREATE INDEX "StudySession_userId_taskId_idx" ON "StudySession"("userId", "taskId");

-- CreateIndex
CREATE INDEX "Task_userId_completedAt_idx" ON "Task"("userId", "completedAt");

