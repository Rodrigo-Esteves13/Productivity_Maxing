// Tells the other tabs the Focus session changed (started, stopped),
// so they all show the same state without waiting for the next request.

const CHANNEL_NAME = 'pmaxing-focus';

function open(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
}

/** Tells the other tabs "the session changed". Does not reach this tab itself. */
export function announceSessionChanged(): void {
  const channel = open();
  if (!channel) return;
  channel.postMessage('changed');
  channel.close();
}

/** Runs `onChange` when ANOTHER tab announces a change. Returns the unsubscribe function. */
export function onSessionChangedElsewhere(onChange: () => void): () => void {
  const channel = open();
  if (!channel) return () => {};
  channel.onmessage = onChange;
  return () => channel.close();
}
