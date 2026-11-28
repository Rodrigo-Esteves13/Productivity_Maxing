// Polling intervals (ms) in a single place (F-53), instead of magic numbers.
export const POLL_MS = {
  accountBlockedStatus: 30_000,
  friendHub: 30_000,
  myShares: 30_000,
  notesAccess: 20_000,
  social: 20_000,
  socialPending: 60_000,
  sharedEntryGate: 8_000,
} as const;
