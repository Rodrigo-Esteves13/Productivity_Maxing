// Coordinator of the "live" refreshes (F-23): all refresh requests go through
// a single queue and leave one at a time, LIVE_STAGGER_MS apart, instead of
// in a burst when the tab regains focus. No React or DOM, so it can be
// tested (see useLiveRefresh).

// Two triggers (focus, visibility, tick) of the same screen closer than
// this count as one.
export const LIVE_MIN_GAP_MS = 2000;
// Gap between requests of different screens/cards.
export const LIVE_STAGGER_MS = 150;

export interface LiveRefreshHandle {
  /** Focus, visibility or tick: only runs when visible and respects LIVE_MIN_GAP_MS. */
  request: () => void;
  /** Service worker push: always runs (even hidden, no minimum interval). */
  push: () => void;
  unregister: () => void;
}

interface Subscriber {
  run: () => void;
  lastRunAt: number;
  queued: boolean;
  forced: boolean;
}

export function createLiveRefreshScheduler(isVisible: () => boolean) {
  const subscribers = new Set<Subscriber>();
  const queue: Subscriber[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const drain = (): void => {
    timer = null;
    let next = queue.shift();
    while (next) {
      next.queued = false;
      const forced = next.forced;
      next.forced = false;
      if (forced || isVisible()) {
        if (!forced) next.lastRunAt = Date.now();
        // The timer is marked before running: an error in one refresh does not
        // stop the queue.
        timer = setTimeout(drain, LIVE_STAGGER_MS);
        next.run();
        return;
      }
      next = queue.shift();
    }
  };

  const enqueue = (subscriber: Subscriber, forced: boolean): void => {
    if (!subscribers.has(subscriber)) return;
    if (!forced && (!isVisible() || Date.now() - subscriber.lastRunAt < LIVE_MIN_GAP_MS)) return;
    subscriber.forced = subscriber.forced || forced;
    if (subscriber.queued) return;
    subscriber.queued = true;
    queue.push(subscriber);
  };

  const start = (): void => {
    if (timer === null) drain();
  };

  const dispatch = (targets: Subscriber[], forced: boolean): void => {
    // All join the queue before the first one runs: an error in it does not
    // leave the others out.
    for (const subscriber of targets) enqueue(subscriber, forced);
    start();
  };

  return {
    register(run: () => void): LiveRefreshHandle {
      const subscriber: Subscriber = { run, lastRunAt: Number.NEGATIVE_INFINITY, queued: false, forced: false };
      subscribers.add(subscriber);
      return {
        request: () => dispatch([subscriber], false),
        push: () => dispatch([subscriber], true),
        unregister: () => {
          subscribers.delete(subscriber);
          const index = queue.indexOf(subscriber);
          if (index >= 0) queue.splice(index, 1);
        },
      };
    },
    /** Applies a trigger to all registered ones, in registration order. */
    requestAll: (): void => dispatch([...subscribers], false),
    pushAll: (): void => dispatch([...subscribers], true),
    size: (): number => subscribers.size,
  };
}
