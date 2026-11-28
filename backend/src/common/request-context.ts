import { AsyncLocalStorage } from 'node:async_hooks';

interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Runs `fn` with the requestId available via getRequestId() in the whole async chain. */
export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return storage.run({ requestId }, fn);
}

/** requestId of the current request, or undefined outside a request (startup, internal cron). */
export function getRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}
