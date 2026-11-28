// Serializes writes per key (areaId + field): runs one at a time, in arrival
// order, and skips those already replaced by a more recent one before they
// start. So the server always ends up with the last value and an old
// response never arrives after a new one.
export type QueueOutcome = 'done' | 'superseded';

export function createLatestWinsQueue() {
  const tails = new Map<string, Promise<unknown>>();
  const latest = new Map<string, number>();
  let seq = 0;

  return function enqueue(key: string, task: () => Promise<void>): Promise<QueueOutcome> {
    const mine = ++seq;
    latest.set(key, mine);
    const previous = tails.get(key) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined)
      .then(async (): Promise<QueueOutcome> => {
        if (latest.get(key) !== mine) return 'superseded';
        await task();
        return 'done';
      });
    const tail = run.catch(() => undefined).then(() => {
      if (tails.get(key) === tail) {
        tails.delete(key);
        latest.delete(key);
      }
    });
    tails.set(key, tail);
    return run;
  };
}
