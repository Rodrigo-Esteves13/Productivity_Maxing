// Periodic push notifications that can be turned off one by one. Mirrors the
// backend MUTABLE_PUSH_KEYS (push/push-messages.ts): the backend rejects
// any value outside this list.
export const MUTABLE_PUSH_KINDS = [
  'streakRisk',
  'dueTodayDigest',
  'moneyReminder',
  'budgetWarn',
  'budgetOver',
  'leisureBudgetWarn',
  'leisureBudgetOver',
  'absenceLimitNear',
  'gradeAlmostThere',
  'accountAnniversary',
] as const;

export type MutablePushKind = (typeof MUTABLE_PUSH_KINDS)[number];

/** New list of disabled types after turning one on/off. */
export function toggleMutedKind(muted: readonly string[], kind: MutablePushKind, enabled: boolean): string[] {
  const rest = muted.filter((k) => k !== kind);
  return enabled ? rest : [...rest, kind];
}
