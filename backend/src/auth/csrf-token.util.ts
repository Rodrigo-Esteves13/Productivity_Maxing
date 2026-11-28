// Format of the token that AuthService.generateCsrfToken() produces:
// randomBytes(32).toString('hex') = 64 hexadecimal characters.
const CSRF_TOKEN_PATTERN = /^[a-f0-9]{64}$/;

/**
 * True if the value has the format of one of our CSRF tokens. Lets
 * GET /auth/csrf reuse the cookie the browser already has (instead of swapping
 * it for a new one) without returning junk that someone put in the cookie.
 */
export function isWellFormedCsrfToken(value: unknown): value is string {
  return typeof value === 'string' && CSRF_TOKEN_PATTERN.test(value);
}
