// F-02: which parts of the medication card need to be fetched again after
// each save (before it was always the 4 requests).

export type MedicationPart = 'medications' | 'day' | 'intakes' | 'disclaimer';

export const ALL_MEDICATION_PARTS: readonly MedicationPart[] = ['medications', 'day', 'intakes', 'disclaimer'];
// What changes with the shown day: everything except the legal notice.
export const MEDICATION_DATA_PARTS: readonly MedicationPart[] = ['medications', 'day', 'intakes'];

export const MEDICATION_RELOAD = {
  // A new medication has no "as needed" intakes yet.
  add: ['medications', 'day'],
  update: ['medications', 'day'],
  // Intakes show the medication name.
  rename: ['medications', 'day', 'intakes'],
  remove: ['medications', 'day', 'intakes'],
  intake: ['intakes'],
  disclaimer: ['disclaimer'],
} as const satisfies Record<string, readonly MedicationPart[]>;

/** Merges the requested parts with those left to update, without duplicates. */
export function mergeParts(
  parts: readonly MedicationPart[],
  stale: readonly MedicationPart[],
): MedicationPart[] {
  return ALL_MEDICATION_PARTS.filter((part) => parts.includes(part) || stale.includes(part));
}
