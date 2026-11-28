import { formatEnumLabel } from './formatEnumLabel';

interface KeyedOption {
  key: string;
  label: string;
}

// TaskType and AcademicTaskType are no longer a fixed enum (see schema.prisma):
// `key` is the stable identifier used in code, `label` is the text the
// admin freely edits for the UI. Showing the `key` directly (e.g. through
// formatEnumLabel) is always wrong for these two cases: that only suits
// real enums such as Difficulty/ProgressStatus, which remain fixed and in
// English in the DB.
//
// The fallback to formatEnumLabel(key) only exists for the rare case where the key
// no longer matches any loaded option (e.g. data in the middle of a
// refresh), so a blank screen is never shown.
export function resolveOptionLabel(
  key: string | null | undefined,
  options: KeyedOption[],
): string | null {
  if (!key) return null;
  return options.find((o) => o.key === key)?.label ?? formatEnumLabel(key);
}
