import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertAreaAccessible } from '../areas/area-access';
import {
  canonicalQuizText,
  recheckCanonicalQuiz,
  sanitizeQuizText,
} from './quiz-check';
import { genStatKey, normalizeGenerators } from './quiz-generators';
import { sanitizeQuizDiagram, type QuizDiagram } from './quiz-diagram';
import { QUIZ_TITLE_MAX, type Quiz } from './quiz-format';
import { ImportQuizDto, SubmitAttemptDto, UpdateQuizDto } from './dto/quiz.dto';
import {
  MAX_QUIZZES_PER_USER,
  QUIZ_ATTEMPT_LOG_KEY,
  QUIZ_ATTEMPTS_KEPT,
  QUIZ_QUESTION_ID,
} from './quizzes.constants';
import {
  NO_TIME,
  appendAttempt,
  readAttemptLog,
  subtractAttempt,
  type LoggedAttempt,
} from './quiz-attempt-log';

export interface QuestionStat {
  seen: number;
  correct: number;
  last: boolean;
  // Tempo ativo acumulado (ms) e quantas respostas trouxeram tempo.
  timeMs: number;
  timed: number;
  // Server clock (epoch ms); 0 = never.
  lastAt: number;
  wrongAt: number;
  // Removed from the wrong list by the user (goes back to false on a wrong answer).
  dismissed: boolean;
}
export type QuizStats = Record<string, QuestionStat>;

const PERCENT = 100;

const SUMMARY = {
  id: true,
  title: true,
  language: true,
  questionCount: true,
  lastScorePct: true,
  createdAt: true,
} satisfies Prisma.QuizSelect;

// Who shared the copy (only the name, never the email) and whether the quiz has an active share.
const SHARE_INFO = {
  sharedBy: { select: { name: true } },
  share: { select: { id: true } },
} satisfies Prisma.QuizSelect;

function withShareInfo<
  T extends {
    sharedBy?: { name: string | null } | null;
    share?: { id: string } | null;
  },
>(row: T) {
  const { sharedBy, share, ...rest } = row;
  return {
    ...rest,
    sharedBy: sharedBy ? { name: sharedBy.name ?? '' } : null,
    isShared: Boolean(share),
  };
}

const ATTEMPT = {
  id: true,
  mode: true,
  total: true,
  correct: true,
  durationMs: true,
  planned: true,
  finishedAt: true,
} satisfies Prisma.QuizAttemptSelect;

const NOT_FOUND = 'Quiz not found.';
const TASK_NOT_FOUND = `Task not found or you don't have access.`;
// Single message for any import rejection: does not say what failed.
const IMPORT_REFUSED = 'This quiz did not pass the checks.';
// Keys that never pass into a returned object (prototype pollution),
// nor names inherited from Object.prototype ("toString", "valueOf"...).
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isReservedKey = (key: string): boolean =>
  FORBIDDEN_KEYS.has(key) || key in Object.prototype;

// Stored number read without trusting the DB: safe integer >= 0, otherwise 0.
const safeCount = (v: unknown): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;

const EMPTY_STAT: QuestionStat = {
  seen: 0,
  correct: 0,
  last: false,
  timeMs: 0,
  timed: 0,
  lastAt: 0,
  wrongAt: 0,
  dismissed: false,
};

// Stored figures, read without trusting the DB: each one goes through diagram
// validation again; whatever is not a valid diagram (e.g. old SVG) is dropped.
function readFigures(raw: Prisma.JsonValue): Record<string, QuizDiagram> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, QuizDiagram> = {};
  Object.entries(raw).forEach(([id, value]) => {
    const { diagram } = sanitizeQuizDiagram(value);
    if (diagram && !isReservedKey(id)) out[id] = diagram;
  });
  return out;
}

// Reads the stored statistics without trusting the shape (Json from the DB). Object without
// prototype: an old id such as "toString" is a normal key, never reads an
// inherited function. Forbidden keys ("__proto__"...) are never valid ids.
function readStats(raw: Prisma.JsonValue): QuizStats {
  const out = Object.create(null) as QuizStats;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.entries(raw).forEach(([id, v]) => {
    if (
      !FORBIDDEN_KEYS.has(id) &&
      v &&
      typeof v === 'object' &&
      !Array.isArray(v)
    ) {
      const s = v as Record<string, unknown>;
      out[id] = {
        seen: safeCount(s.seen),
        correct: safeCount(s.correct),
        last: s.last === true,
        timeMs: safeCount(s.timeMs),
        timed: safeCount(s.timed),
        lastAt: safeCount(s.lastAt),
        wrongAt: safeCount(s.wrongAt),
        dismissed: s.dismissed === true,
      };
    }
  });
  return out;
}

// The Json to save: statistics per question and, if any, the log.
function statsJson(
  stats: QuizStats,
  log: LoggedAttempt[],
): Prisma.InputJsonValue {
  return {
    ...stats,
    ...(log.length > 0 ? { [QUIZ_ATTEMPT_LOG_KEY]: log } : {}),
  } as unknown as Prisma.InputJsonValue;
}

function questionIds(raw: Prisma.JsonValue): Set<string> {
  if (!Array.isArray(raw)) return new Set();
  return new Set(
    raw.flatMap((q) =>
      q &&
      typeof q === 'object' &&
      !Array.isArray(q) &&
      typeof q.id === 'string'
        ? [q.id]
        : [],
    ),
  );
}

// Reads the import text and only accepts it if it is exactly the canonical text the
// server generates for the quiz verified now. The byte by byte comparison rejects
// everything JSON.parse hides: repeated keys, numbers written differently
// (72.0, 7.2e1), \u escapes, "__proto__" keys and any extra space.
function readCanonicalQuiz(quizJson: string): Quiz {
  let payload: unknown;
  try {
    payload = JSON.parse(quizJson);
  } catch {
    throw new BadRequestException(IMPORT_REFUSED);
  }
  const quiz = recheckCanonicalQuiz(payload);
  if (!quiz || canonicalQuizText(quiz) !== quizJson)
    throw new BadRequestException(IMPORT_REFUSED);
  return quiz;
}

@Injectable()
export class QuizzesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.quiz.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MAX_QUIZZES_PER_USER,
      select: {
        ...SUMMARY,
        ...SHARE_INFO,
        // Ultimo uso: a tentativa mais recente.
        attempts: {
          orderBy: { finishedAt: 'desc' },
          take: 1,
          select: { finishedAt: true },
        },
      },
    });
    return rows.map(({ attempts, ...row }) => ({
      ...withShareInfo(row),
      lastUsedAt: attempts[0]?.finishedAt ?? null,
    }));
  }

  async get(userId: string, id: string) {
    const quiz = await this.prisma.quiz.findFirst({
      where: { id, userId },
      select: {
        ...SUMMARY,
        secondsPerQuestion: true,
        topics: true,
        questions: true,
        figures: true,
        generators: true,
        stats: true,
        ...SHARE_INFO,
        areaId: true,
        taskId: true,
        area: { select: { id: true, name: true } },
        task: { select: { id: true, title: true, deletedAt: true } },
        attempts: {
          orderBy: { finishedAt: 'desc' },
          take: QUIZ_ATTEMPTS_KEPT,
          select: ATTEMPT,
        },
      },
    });
    if (!quiz) throw new NotFoundException(NOT_FOUND);
    return {
      ...withShareInfo(quiz),
      figures: readFigures(quiz.figures),
      generators: normalizeGenerators(quiz.generators),
      stats: readStats(quiz.stats),
      areaId: quiz.areaId ?? null,
      // A deleted task shows as not linked (the link returns with "Undo").
      taskId: quiz.task?.deletedAt ? null : (quiz.taskId ?? null),
      area: quiz.area ?? null,
      task:
        quiz.task && !quiz.task.deletedAt
          ? { id: quiz.task.id, title: quiz.task.title }
          : null,
    };
  }

  /**
   * Verifies the whole quiz again on the server before saving. Strict
   * rule: the client sends the canonical text of checkQuizText and it only passes if
   * the server check yields exactly the same text, byte by byte, without
   * warnings or skipped questions. Always saves the server output, never what
   * was received.
   */
  async import(userId: string, dto: ImportQuizDto) {
    const quiz = readCanonicalQuiz(dto.quizJson);
    const created = await this.prisma.$transaction(async (tx) => {
      // Locks the user row until the end of the transaction: parallel imports
      // of the same user wait here, so the count and the
      // create never exceed the limit.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
      const count = await tx.quiz.count({ where: { userId } });
      if (count >= MAX_QUIZZES_PER_USER) {
        throw new BadRequestException(
          `You can keep at most ${MAX_QUIZZES_PER_USER} quizzes.`,
        );
      }
      return tx.quiz.create({
        data: {
          userId,
          title: quiz.title || 'Quiz',
          language: quiz.language,
          secondsPerQuestion: quiz.secondsPerQuestion,
          topics: quiz.topics,
          questions: quiz.questions as unknown as Prisma.InputJsonValue,
          figures: quiz.figures as unknown as Prisma.InputJsonValue,
          questionCount: quiz.questions.length,
        },
        select: SUMMARY,
      });
    });
    // Only a quiz without skipped questions gets in (the client already removed them).
    return { ...created, skipped: 0 };
  }

  async update(userId: string, id: string, dto: UpdateQuizDto) {
    if (
      dto.title === undefined &&
      dto.generators === undefined &&
      dto.areaId === undefined &&
      dto.taskId === undefined
    ) {
      throw new BadRequestException('Nothing to update.');
    }
    const data: Prisma.QuizUpdateManyMutationInput = {};
    if (dto.title !== undefined) {
      const title = sanitizeQuizText(
        dto.title,
        QUIZ_TITLE_MAX,
        undefined,
        false,
      );
      if (!title) throw new BadRequestException('The title cannot be empty.');
      data.title = title;
    }
    if (dto.generators !== undefined) {
      data.generators = normalizeGenerators(dto.generators);
    }
    await this.applyLinks(userId, dto, data);
    const { count } = await this.prisma.quiz.updateMany({
      where: { id, userId },
      data,
    });
    if (count === 0) throw new NotFoundException(NOT_FOUND);
    return { id, ...data };
  }

  /**
   * Validates and adds areaId/taskId to the update. Same rule as study sessions
   * (StudySessionsService.start): official or own Area (assertAreaAccessible)
   * and a Task of the user; 404 otherwise. A task without areaId in the request inherits the
   * Area of the task; areaId null also unlinks the task.
   */
  private async applyLinks(
    userId: string,
    dto: UpdateQuizDto,
    data: Prisma.QuizUpdateManyMutationInput & {
      areaId?: string | null;
      taskId?: string | null;
    },
  ) {
    if (dto.taskId) {
      const task = await this.prisma.task.findFirst({
        where: { id: dto.taskId, userId },
        select: { id: true, areaId: true },
      });
      if (!task) throw new NotFoundException(TASK_NOT_FOUND);
      data.taskId = task.id;
      if (dto.areaId === undefined) data.areaId = task.areaId;
    } else if (dto.taskId === null) {
      data.taskId = null;
    }
    if (dto.areaId) {
      await assertAreaAccessible(this.prisma, userId, dto.areaId);
      data.areaId = dto.areaId;
    } else if (dto.areaId === null) {
      data.areaId = null;
      data.taskId = null;
    }
  }

  async remove(userId: string, id: string) {
    const { count } = await this.prisma.quiz.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException(NOT_FOUND);
  }

  /** Saves an attempt and updates the state of each question (owner only). */
  submitAttempt(userId: string, id: string, dto: SubmitAttemptDto) {
    return this.prisma.$transaction(async (tx) => {
      // Locks the quiz row until the end: two simultaneous attempts
      // read and save the statistics one after the other (none is lost).
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Quiz" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException(NOT_FOUND);
      const quiz = await tx.quiz.findFirst({
        where: { id, userId },
        select: { questions: true, generators: true, stats: true },
      });
      if (!quiz) throw new NotFoundException(NOT_FOUND);

      const known = questionIds(quiz.questions);
      // gen-<type> keys of the enabled generators: may repeat (each one counts).
      const genKeys = new Set(
        normalizeGenerators(quiz.generators).map(genStatKey),
      );
      const seen = new Set<string>();
      const results = dto.results.filter((r) => {
        if (genKeys.has(r.questionId)) return true;
        if (!known.has(r.questionId) || seen.has(r.questionId)) return false;
        seen.add(r.questionId);
        return true;
      });
      if (results.length === 0) {
        throw new BadRequestException('No answers for this quiz.');
      }

      const stats = readStats(quiz.stats);
      const now = Date.now();
      results.forEach(({ questionId, correct, timeMs }) => {
        const prev = Object.hasOwn(stats, questionId)
          ? stats[questionId]
          : EMPTY_STAT;
        stats[questionId] = {
          seen: prev.seen + 1,
          correct: prev.correct + (correct ? 1 : 0),
          last: correct,
          timeMs: prev.timeMs + (timeMs ?? 0),
          timed: prev.timed + (timeMs === undefined ? 0 : 1),
          lastAt: now,
          wrongAt: correct ? prev.wrongAt : now,
          dismissed: correct ? prev.dismissed : false,
        };
      });
      const correct = results.filter((r) => r.correct).length;
      const lastScorePct = Math.round((correct / results.length) * PERCENT);
      // Planned: never fewer than the answered ones nor more than those of the quiz.
      const planned = Math.min(
        Math.max(dto.planned ?? 0, results.length),
        Math.max(known.size, results.length),
      );

      const old = await tx.quizAttempt.findMany({
        where: { quizId: id, userId },
        orderBy: { finishedAt: 'desc' },
        skip: QUIZ_ATTEMPTS_KEPT - 1,
        select: { id: true },
      });
      const attempt = await tx.quizAttempt.create({
        data: {
          quizId: id,
          userId,
          mode: dto.mode,
          total: results.length,
          correct,
          durationMs: dto.durationMs,
          planned,
        },
        select: ATTEMPT,
      });
      const log = appendAttempt(
        readAttemptLog(quiz.stats),
        {
          id: attempt.id,
          at: now,
          a: results.map(({ questionId, correct, timeMs }) => [
            questionId,
            correct ? 1 : 0,
            timeMs ?? NO_TIME,
          ]),
        },
        old.map((a) => a.id),
      );
      await tx.quiz.update({
        where: { id },
        data: { stats: statsJson(stats, log), lastScorePct },
      });
      await tx.quizAttempt.deleteMany({
        where: { id: { in: old.map((a) => a.id) }, userId },
      });
      return { attempt, stats, lastScorePct };
    });
  }

  /**
   * Runs a write with the quiz row locked (owner only): statistics reads and
   * writes are serialized, as in submitAttempt.
   */
  private lockedWrite(
    userId: string,
    id: string,
    run: (
      tx: Prisma.TransactionClient,
      quiz: { stats: Prisma.JsonValue },
    ) => Promise<void>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Quiz" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException(NOT_FOUND);
      const quiz = await tx.quiz.findFirst({
        where: { id, userId },
        select: { stats: true },
      });
      if (!quiz) throw new NotFoundException(NOT_FOUND);
      await run(tx, quiz);
    });
  }

  private async saveStats(
    tx: Prisma.TransactionClient,
    id: string,
    stats: QuizStats,
    log: LoggedAttempt[],
  ) {
    await tx.quiz.update({
      where: { id },
      data: { stats: statsJson(stats, log) },
    });
  }

  /** Deletes the attempt history of the quiz and the last score. */
  clearAttempts(userId: string, id: string) {
    return this.lockedWrite(userId, id, async (tx, quiz) => {
      await tx.quizAttempt.deleteMany({ where: { quizId: id, userId } });
      // Statistics remain; the per attempt log is no longer of use.
      const hasLog = readAttemptLog(quiz.stats).length > 0;
      await tx.quiz.update({
        where: { id },
        data: {
          lastScorePct: null,
          ...(hasLog ? { stats: statsJson(readStats(quiz.stats), []) } : {}),
        },
      });
    });
  }

  /**
   * Deletes an attempt; the last score becomes that of the most recent one
   * left. If the answers of the attempt are in the log, they are subtracted
   * from the per question statistics; old attempts leave them as they are.
   */
  removeAttempt(userId: string, id: string, attemptId: string) {
    return this.lockedWrite(userId, id, async (tx, quiz) => {
      const { count } = await tx.quizAttempt.deleteMany({
        where: { id: attemptId, quizId: id, userId },
      });
      if (count === 0) throw new NotFoundException('Attempt not found.');
      const latest = await tx.quizAttempt.findFirst({
        where: { quizId: id, userId },
        orderBy: { finishedAt: 'desc' },
        select: { total: true, correct: true },
      });
      const lastScorePct = latest?.total
        ? Math.round((latest.correct / latest.total) * PERCENT)
        : null;
      const log = readAttemptLog(quiz.stats);
      const removed = log.find((e) => e.id === attemptId);
      let recomputed: Prisma.InputJsonValue | undefined;
      if (removed) {
        const remaining = log.filter((e) => e !== removed);
        const stats = readStats(quiz.stats);
        subtractAttempt(stats, removed, remaining);
        recomputed = statsJson(stats, remaining);
      }
      await tx.quiz.update({
        where: { id },
        data: {
          lastScorePct,
          ...(recomputed ? { stats: recomputed } : {}),
        },
      });
    });
  }

  /** Resets the per question statistics to zero. */
  clearStats(userId: string, id: string) {
    return this.lockedWrite(userId, id, async (tx) => {
      await this.saveStats(tx, id, Object.create(null) as QuizStats, []);
    });
  }

  /** Removes all questions (last === false) from the wrong list. */
  dismissWrong(userId: string, id: string) {
    return this.lockedWrite(userId, id, async (tx, quiz) => {
      const stats = readStats(quiz.stats);
      Object.values(stats).forEach((s) => {
        if (!s.last) s.dismissed = true;
      });
      await this.saveStats(tx, id, stats, readAttemptLog(quiz.stats));
    });
  }

  /** Removes a question from the wrong list; invalid id = 400, unknown = 404. */
  dismissWrongOne(userId: string, id: string, questionId: string) {
    if (!QUIZ_QUESTION_ID.test(questionId)) {
      throw new BadRequestException('Invalid question id.');
    }
    return this.lockedWrite(userId, id, async (tx, quiz) => {
      const stats = readStats(quiz.stats);
      if (isReservedKey(questionId) || !Object.hasOwn(stats, questionId)) {
        throw new NotFoundException('Question not found.');
      }
      stats[questionId].dismissed = true;
      await this.saveStats(tx, id, stats, readAttemptLog(quiz.stats));
    });
  }
}
