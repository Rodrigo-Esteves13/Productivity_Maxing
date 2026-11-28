// URLs coming from the browser (web-vitals, crash reports) before going to the
// logs: only the path, without query or hash, and without segments that are secrets.
// The frontend already cleans them (lib/telemetryUrl.ts), but an old cached client
// or a forged request cannot put a token in the logs: the password reset link
// carries the recovery token in the hash, and /shared/:token and
// /packs/:code grant access to whoever has the link.
const CLIENT_SECRET_SEGMENTS: RegExp[] = [
  /^(\/shared\/)[^/]+/,
  /^(\/packs\/)[^/]+/,
];
// Base only so the parser accepts relative paths; never appears in the output.
const PARSE_BASE = 'http://client.invalid';

export function sanitizeClientUrl(raw: string): string {
  let pathname: string;
  try {
    pathname = new URL(raw, PARSE_BASE).pathname;
  } catch {
    return '[invalid url]';
  }
  return CLIENT_SECRET_SEGMENTS.reduce(
    (path, pattern) => path.replace(pattern, '$1[redacted]'),
    pathname,
  );
}
