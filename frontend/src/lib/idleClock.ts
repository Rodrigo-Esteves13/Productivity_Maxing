// Last activity of the person in the app, shared between tabs through localStorage:
// activity in one tab counts for all (someone studying in one tab and reading in
// another is not idle).

const ACTIVITY_KEY = 'pmaxing:last-activity';
// With no activity for longer than this, asks "are you still studying?".
export const IDLE_PROMPT_MS = 20 * 60 * 1000;
const WRITE_THROTTLE_MS = 5_000;

/** Idle if more than the limit has passed since the last activity. Pure. */
export function isIdle(lastActivityMs: number, nowMs: number, thresholdMs: number = IDLE_PROMPT_MS): boolean {
  return nowMs - lastActivityMs > thresholdMs;
}

export function readLastActivity(): number | null {
  try {
    const raw = localStorage.getItem(ACTIVITY_KEY);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function writeLastActivity(ms: number): void {
  try {
    localStorage.setItem(ACTIVITY_KEY, String(ms));
  } catch {
    // No localStorage: no idle detection across tabs.
  }
}

const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;

/** Starts recording the activity of this tab. Returns the stop function. */
export function startActivityTracking(): () => void {
  let lastWrite = 0;
  const mark = () => {
    const now = Date.now();
    if (now - lastWrite < WRITE_THROTTLE_MS) return;
    lastWrite = now;
    writeLastActivity(now);
  };
  mark();
  for (const name of ACTIVITY_EVENTS) window.addEventListener(name, mark, { passive: true });
  window.addEventListener('focus', mark);
  return () => {
    for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, mark);
    window.removeEventListener('focus', mark);
  };
}

/** Resets the activity to "now" (e.g. "yes, I am still here"). */
export function touchActivity(): void {
  writeLastActivity(Date.now());
}
