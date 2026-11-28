import { loadPrefs } from '../hooks/useAccessibilityPrefs';

// Event that CompletionBurst (mounted once in App) listens to in order to show
// the animation. An event instead of a Context: whoever completes tasks (hooks of
// several pages, the global timer) does not need to know where the animation lives.
export const TASK_COMPLETED_EVENT = 'pm:task-completed';
// Short vibration (ms). A single pulse: a longer pattern felt like an error.
const VIBRATION_MS = 35;

export function prefersReducedMotion(): boolean {
  const prefs = loadPrefs();
  if (prefs.reduceMotion) return true;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

// Called after one or more tasks become completed (successfully).
// Respects the Profile "Celebrate completed tasks" switch; vibrates only
// where the browser supports it (in practice, Android phones).
export function celebrateCompletion(count = 1): void {
  if (typeof window === 'undefined' || count <= 0) return;
  if (!loadPrefs().celebrate) return;
  try {
    navigator.vibrate?.(VIBRATION_MS);
  } catch {
    // Some browsers throw outside a user gesture; that is fine.
  }
  window.dispatchEvent(new CustomEvent(TASK_COMPLETED_EVENT, { detail: { count } }));
}
