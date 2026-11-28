import { ACCOUNT_SCOPED_KEYS, accountStorageKey } from './storageKeys';

// Average target of the "what do I need" calculator, stored per Area (or for the
// whole period) only in this browser. Map { key: field text }.
export type GradeTargets = Record<string, string>;

export function parseGradeTargets(raw: string | null): GradeTargets {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
    return Object.fromEntries(
      Object.entries(data).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    return {};
  }
}

// An empty value deletes the entry, so the map does not grow with dead keys.
export function withGradeTarget(targets: GradeTargets, key: string, value: string): GradeTargets {
  const { [key]: _dropped, ...rest } = targets;
  void _dropped;
  return value === '' ? rest : { ...rest, [key]: value };
}

export function loadGradeTargets(): GradeTargets {
  try {
    return parseGradeTargets(localStorage.getItem(accountStorageKey(ACCOUNT_SCOPED_KEYS.gradeTargets)));
  } catch {
    return {};
  }
}

export function saveGradeTargets(targets: GradeTargets): void {
  try {
    localStorage.setItem(accountStorageKey(ACCOUNT_SCOPED_KEYS.gradeTargets), JSON.stringify(targets));
  } catch {
    // No storage (private mode): the target only lasts for this visit.
  }
}
