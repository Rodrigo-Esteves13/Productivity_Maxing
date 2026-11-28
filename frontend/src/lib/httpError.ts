export const HTTP_CONFLICT = 409;
export const HTTP_UNAUTHORIZED = 401;
export const HTTP_BAD_REQUEST = 400;
export const HTTP_FORBIDDEN = 403;
export const HTTP_NOT_FOUND = 404;
export const HTTP_TOO_MANY_REQUESTS = 429;

/** HTTP code of an axios error, or undefined if it is not a response error. */
export function getHttpStatus(error: unknown): number | undefined {
  return (error as { response?: { status?: number } } | null)?.response?.status;
}

/** Stable code the backend put in an error body (e.g. "INVALID_PASSWORD_LINK"). */
export function getApiCode(error: unknown): string | undefined {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Readable message the backend sent in an error (e.g. "This overlaps another
 * study session."), or `fallback` if there is none. ValidationPipe may
 * return a list of messages: joins them.
 */
export function getApiMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message;
  if (typeof message === 'string' && message.trim()) return message;
  if (Array.isArray(message) && message.length > 0) return message.join(' ');
  return fallback;
}
