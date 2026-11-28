import { Transform } from 'class-transformer';

// Supabase Auth treats email case-insensitively, but User.email is a normal String
// @unique (case-sensitive in Postgres). Always normalizing to lowercase (and
// trimmed) avoids a second account for "Rodrigo@x.pt" vs "rodrigo@x.pt". Old rows
// with uppercase are not rewritten: lookups use `mode: 'insensitive'`.
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Decorator for DTOs (the global ValidationPipe runs with transform: true).
export function NormalizeEmail(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  );
}

// Prisma filter to look up a User by email case-insensitively.
export function emailEquals(email: string) {
  return { equals: normalizeEmail(email), mode: 'insensitive' as const };
}
