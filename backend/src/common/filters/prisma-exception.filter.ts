import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import {
  PRISMA_FOREIGN_KEY_VIOLATION,
  PRISMA_RECORD_NOT_FOUND,
  PRISMA_UNIQUE_VIOLATION,
  safePrismaSummary,
} from '../prisma-errors';

interface MappedError {
  status: HttpStatus;
  message: string;
  error: string;
}

const NOT_FOUND: MappedError = {
  status: HttpStatus.NOT_FOUND,
  message: 'Resource not found.',
  error: 'Not Found',
};
const CONFLICT: MappedError = {
  status: HttpStatus.CONFLICT,
  message: 'The request conflicts with existing data.',
  error: 'Conflict',
};
const BAD_REQUEST: MappedError = {
  status: HttpStatus.BAD_REQUEST,
  message: 'Invalid request data.',
  error: 'Bad Request',
};
const INTERNAL: MappedError = {
  status: HttpStatus.INTERNAL_SERVER_ERROR,
  message: 'Internal server error',
  error: 'Internal Server Error',
};

const CODE_MAP: Record<string, MappedError> = {
  [PRISMA_RECORD_NOT_FOUND]: NOT_FOUND,
  [PRISMA_UNIQUE_VIOLATION]: CONFLICT,
  [PRISMA_FOREIGN_KEY_VIOLATION]: CONFLICT,
};

/**
 * Global filter for Prisma errors that no service handled (S-14). Without
 * it, everything ended in 500: a nonexistent id in a delete (P2025) or an
 * invalid Date (PrismaClientValidationError) looked like server failures.
 *
 * P2025 -> 404, P2002 and P2003 -> 409, PrismaClientValidationError -> 400.
 * The message is always generic (no table or column names to the client);
 * the detail stays only in the log. Any other Prisma code is still a generic
 * 500, as before.
 *
 * HTTP exceptions thrown by the services (NotFoundException, etc.) do not
 * pass through here: this filter only catches the Prisma error types.
 */
@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientValidationError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const mapped = mapPrismaError(exception);

    const detail = safePrismaSummary(exception);
    if (mapped.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `Unhandled Prisma error: ${detail}`,
        stackFramesOnly(exception),
      );
    } else {
      this.logger.warn(`${mapped.status} from Prisma error: ${detail}`);
    }

    response.status(mapped.status).json({
      statusCode: mapped.status,
      message: mapped.message,
      error: mapped.error,
    });
  }
}

// Stack line that is a frame ("    at ..."), not part of the message.
const STACK_FRAME = /^\s+at /;

// Only the stack frames: the first part of the stack repeats the message.
function stackFramesOnly(exception: unknown): string | undefined {
  if (!(exception instanceof Error) || !exception.stack) return undefined;
  return exception.stack
    .split('\n')
    .filter((line) => STACK_FRAME.test(line))
    .join('\n');
}

export function mapPrismaError(exception: unknown): MappedError {
  if (exception instanceof Prisma.PrismaClientValidationError) {
    return BAD_REQUEST;
  }
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    return CODE_MAP[exception.code] ?? INTERNAL;
  }
  return INTERNAL;
}
