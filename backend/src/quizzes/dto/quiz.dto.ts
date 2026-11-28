import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { QuizAttemptMode } from '@prisma/client';
import {
  QUIZ_MAX_FILE_BYTES,
  QUIZ_MAX_QUESTIONS,
  QUIZ_TITLE_MAX,
} from '../quiz-format';
import { GENERATOR_KINDS, type GeneratorKind } from '../quiz-generators';
import {
  QUIZ_ATTEMPT_MAX_DURATION_MS,
  QUIZ_QUESTION_ID,
  QUIZ_QUESTION_MAX_TIME_MS,
} from '../quizzes.constants';

// The quiz arrives as text (canonicalQuizText), never as an object: that way it does not
// pass through class-transformer (quadratic on wide objects, and it rewrote
// what was sent). The server reads it with JSON.parse, checks it field by field in
// quiz-check.ts and only accepts it if its canonical text is byte for byte equal.
// MaxLength counts UTF-16 units, always <= UTF-8 bytes: a quiz within
// QUIZ_MAX_FILE_BYTES always passes; the byte size is measured in the check.
export class ImportQuizDto {
  @IsString()
  @MaxLength(QUIZ_MAX_FILE_BYTES)
  quizJson!: string;
}

export class UpdateQuizDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(QUIZ_TITLE_MAX)
  title?: string;

  // Types of enabled generators (closed list, no duplicates).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(GENERATOR_KINDS.length)
  @IsIn(GENERATOR_KINDS, { each: true })
  @ArrayUnique()
  generators?: GeneratorKind[];

  // Linked course (Area); null = unlink. Absent = do not change.
  @ValidateIf((o: UpdateQuizDto) => o.areaId !== undefined && o.areaId !== null)
  @IsUUID()
  areaId?: string | null;

  // Linked task (e.g. exam); null = unlink. Absent = do not change.
  @ValidateIf((o: UpdateQuizDto) => o.taskId !== undefined && o.taskId !== null)
  @IsUUID()
  taskId?: string | null;
}

export class AttemptResultDto {
  @IsString()
  @Matches(QUIZ_QUESTION_ID)
  questionId!: string;

  @IsBoolean()
  correct!: boolean;

  // Active time spent on this answer (optional; old clients do not send it).
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(QUIZ_QUESTION_MAX_TIME_MS)
  timeMs?: number;
}

export class SubmitAttemptDto {
  @IsEnum(QuizAttemptMode)
  mode!: QuizAttemptMode;

  @IsInt()
  @Min(0)
  @Max(QUIZ_ATTEMPT_MAX_DURATION_MS)
  durationMs!: number;

  // Planned questions (greater than results = partial attempt).
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(QUIZ_MAX_QUESTIONS)
  planned?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(QUIZ_MAX_QUESTIONS)
  @ValidateNested({ each: true })
  @Type(() => AttemptResultDto)
  results!: AttemptResultDto[];
}
