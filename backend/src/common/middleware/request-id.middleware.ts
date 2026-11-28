import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { runWithRequestId } from '../request-context';

export const REQUEST_ID_HEADER = 'x-request-id';

// We only accept "harmless" ids coming from the client: the value ends up in
// logs and in a response header, so no spaces, line breaks or
// arbitrary sizes (log injection / header splitting).
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export function resolveRequestId(incoming: unknown): string {
  return typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming)
    ? incoming
    : randomUUID();
}

/**
 * Assigns an id to each request (the client one, if valid; otherwise a new
 * one), returns it in the `x-request-id` header and stores it in
 * AsyncLocalStorage so JsonLogger adds it to every log line of that request.
 */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const requestId = resolveRequestId(req.headers[REQUEST_ID_HEADER]);
  res.setHeader(REQUEST_ID_HEADER, requestId);
  runWithRequestId(requestId, next);
}
