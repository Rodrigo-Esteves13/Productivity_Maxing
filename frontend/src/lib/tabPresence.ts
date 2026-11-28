// Which app tabs are open, shared through localStorage. It ensures that a
// closing tab does NOT stop the Focus session another tab still has
// open (before, closing a duplicated tab stopped the other tab's session).

const STORAGE_KEY = 'pmaxing:live-tabs';
const BEAT_INTERVAL_MS = 5_000;
// A tab that has not signalled for longer than this counts as closed
// (crash, laptop suspend...).
export const TAB_TTL_MS = 15_000;

export type TabRegistry = Record<string, number>;

/** True if any OTHER tab signalled within the TTL. Pure function. */
export function hasOtherLiveTab(
  registry: TabRegistry,
  selfId: string,
  now: number,
  ttlMs: number = TAB_TTL_MS,
): boolean {
  return Object.entries(registry).some(
    ([tabId, lastSeen]) => tabId !== selfId && now - lastSeen <= ttlMs,
  );
}

function readRegistry(): TabRegistry {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as TabRegistry) : {};
  } catch {
    return {};
  }
}

function writeRegistry(registry: TabRegistry): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(registry));
  } catch {
    // Without localStorage (private mode, quota): the app still works,
    // it only loses the detection of other tabs.
  }
}

const selfId = crypto.randomUUID();

function beat(): void {
  const now = Date.now();
  const registry = readRegistry();
  // Cleans up dead tabs so the registry does not grow forever.
  const alive = Object.fromEntries(
    Object.entries(registry).filter(([, lastSeen]) => now - lastSeen <= TAB_TTL_MS),
  );
  alive[selfId] = now;
  writeRegistry(alive);
}

/** Registers this tab and keeps it "alive". Returns the function that removes it (use on pagehide). */
export function registerTab(): () => void {
  beat();
  const interval = setInterval(beat, BEAT_INTERVAL_MS);
  return () => {
    clearInterval(interval);
    const { [selfId]: _self, ...others } = readRegistry();
    void _self;
    writeRegistry(others);
  };
}

/** Is there another app tab open right now? */
export function isAnotherTabOpen(): boolean {
  return hasOtherLiveTab(readRegistry(), selfId, Date.now());
}
