// Some URLs carry a secret in the path itself (the .ics feed link:
// /feed/<token>.ics). These URLs end up in request logs and in the
// SecurityLog table: they must never keep the token in plain text, otherwise
// whoever reads the logs (or a DB dump) could read everyone's timetable.
// The same for the token of a note share link (whoever has it reads the note
// in Public mode) and for the code of a task pack. "with-me" is a
// literal route, not a token, and stays as it is.
const SECRET_PATH_PATTERNS: RegExp[] = [
  /^(\/feed\/)[^/?#]+/,
  /^(\/notebook\/shared\/)(?!with-me(?:[/?#]|$))[^/?#]+/,
  /^(\/task-packs\/code\/)[^/?#]+/,
];

export function redactSecretPath(url: string): string {
  let result = url;
  for (const pattern of SECRET_PATH_PATTERNS) {
    result = result.replace(pattern, '$1[redacted]');
  }
  return result;
}
