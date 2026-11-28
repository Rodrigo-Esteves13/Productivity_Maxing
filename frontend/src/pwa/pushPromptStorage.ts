// The notification prompt on entry appears ONCE per account and per
// device (push subscriptions are per device). After any
// answer (Turn on, Not now, close) it never appears by itself again: the choice
// then lives in the Push notifications card of the Profile.
const KEY_PREFIX = 'pm-push-prompt-answered:';

export function wasPushPromptAnswered(userId: string): boolean {
  try {
    return window.localStorage.getItem(KEY_PREFIX + userId) === '1';
  } catch {
    // Without localStorage (strict private mode): better not to ask on every
    // page than to insist without being able to remember the answer.
    return true;
  }
}

export function markPushPromptAnswered(userId: string): void {
  try {
    window.localStorage.setItem(KEY_PREFIX + userId, '1');
  } catch {
    // Ignored: see wasPushPromptAnswered.
  }
}

// On sign out the subscription of this device is cancelled (see
// unsubscribeThisDevice): on the next sign in of this account it asks again,
// instead of leaving notifications off without the person knowing.
export function clearPushPromptAnswered(userId: string): void {
  try {
    window.localStorage.removeItem(KEY_PREFIX + userId);
  } catch {
    // Ignored: see wasPushPromptAnswered.
  }
}
