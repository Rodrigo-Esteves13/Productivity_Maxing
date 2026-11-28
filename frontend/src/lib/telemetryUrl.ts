// URL safe for telemetry (web-vitals, crash reports): only the path, without
// query or hash, and without the segments that are secrets. The password reset
// link carries the recovery token in the hash (#access_token=...), and share/bundle
// links carry the token in the path itself. None of that may
// end up in the server logs.
const SECRET_SEGMENT_PATTERNS: RegExp[] = [/^(\/shared\/)[^/]+/, /^(\/packs\/)[^/]+/];

export function telemetryUrl(location: Pick<Location, 'pathname'> = window.location): string {
  return SECRET_SEGMENT_PATTERNS.reduce(
    (path, pattern) => path.replace(pattern, '$1[redacted]'),
    location.pathname,
  );
}
