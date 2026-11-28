// In-memory state that belongs to whoever is signed in. Logout is SPA (no
// reload), so each module registers here how to forget it; this way the
// AuthContext does not have to import (nor pull into the initial bundle) each one.
const resets = new Set<() => void>();

export function onSessionReset(reset: () => void): void {
  resets.add(reset);
}

export function runSessionResets(): void {
  for (const reset of resets) reset();
}
