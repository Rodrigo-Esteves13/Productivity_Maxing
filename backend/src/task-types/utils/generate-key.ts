/**
 * Derives the technical `key` (stable, used by the code, see comment in
 * schema.prisma) from the `label` the admin types. The admin never
 * again sees or edits the key: only the `label` (the "name") is freely
 * editable at any time; the key lives behind it as the
 * immutable identifier, like the `id`, except that the key is readable
 * (used in comparisons in code, e.g. "ACADEMICO"), while `id` is only the PK.
 */
export function slugifyToKey(label: string): string {
  const base = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // removes accents: "Física" -> "Fisica"
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_{2,}/g, '_');

  if (!base) return 'TIPO';

  // The column requires starting with a letter (same rule the old DTOs
  // asked of the user, kept here except that it is now automatic).
  return /^[A-Z]/.test(base) ? base : `T_${base}`;
}
