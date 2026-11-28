import { CanceledError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

interface Shared {
  promise: Promise<AxiosResponse>;
  controller: AbortController;
  waiters: number;
  // Someone waits without a signal: the request is never cancelled by abort.
  pinned: boolean;
  settled: boolean;
}

// Cancels only the wait of whoever asked. When the last waiter cancels (and
// all had a signal), also cancels the network request (F-47).
function abortable(
  shared: Shared,
  key: string,
  inFlight: Map<string, Shared>,
  config: InternalAxiosRequestConfig,
): Promise<AxiosResponse> {
  const signal = config.signal;
  if (!signal) {
    shared.pinned = true;
    return shared.promise.then((response) => ({ ...response, config }));
  }
  return new Promise<AxiosResponse>((resolve, reject) => {
    let done = false;
    const leave = () => {
      done = true;
      shared.waiters -= 1;
      signal.removeEventListener?.('abort', cancel);
    };
    const cancel = () => {
      if (done) return;
      leave();
      if (shared.waiters === 0 && !shared.pinned && !shared.settled) {
        if (inFlight.get(key) === shared) inFlight.delete(key);
        shared.controller.abort();
      }
      reject(new CanceledError(undefined, config));
    };
    shared.waiters += 1;
    if (signal.aborted) return cancel();
    signal.addEventListener?.('abort', cancel);
    shared.promise.then(
      (response) => {
        if (done) return;
        leave();
        resolve({ ...response, config });
      },
      (error: unknown) => {
        if (done) return;
        leave();
        reject(error);
      },
    );
  });
}

// In-flight requests of each created adapter.
const registries = new Set<Map<string, Shared>>();

// After a write or the end of the session, a GET already in flight may
// bring old data or another account's: those already waiting receive it, but
// subsequent reads make a new request.
export function forgetInFlightGets(): void {
  for (const inFlight of registries) inFlight.clear();
}

// Identical GETs at the same time (e.g. the heatmap requested by the tip and by the
// Focus card, the Social counter requested by the Navbar and by the page) share
// ONE network request. Only while in flight: the TTL cache lives in
// queryCache.ts. Each caller receives its own copy of the response (the JSON is
// parsed per caller) and its own cancellation.
export function dedupeGets(
  network: AxiosAdapter,
  keyOf: (config: InternalAxiosRequestConfig) => string,
): AxiosAdapter {
  const inFlight = new Map<string, Shared>();
  registries.add(inFlight);
  return (config) => {
    if ((config.method ?? 'get').toLowerCase() !== 'get') return network(config);
    const key = `${keyOf(config)}|${config.responseType ?? ''}`;
    let shared = inFlight.get(key);
    if (!shared) {
      // Own signal, not that of whoever asked first: if that one cancels, the
      // others still receive the response.
      const controller = new AbortController();
      const created: Shared = {
        promise: Promise.resolve() as unknown as Promise<AxiosResponse>,
        controller,
        waiters: 0,
        pinned: false,
        settled: false,
      };
      created.promise = network({ ...config, signal: controller.signal }).finally(() => {
        created.settled = true;
        if (inFlight.get(key) === created) inFlight.delete(key);
      });
      // With nobody waiting (all cancelled) the rejection is not left unhandled.
      created.promise.catch(() => undefined);
      inFlight.set(key, created);
      shared = created;
    }
    return abortable(shared, key, inFlight, config);
  };
}
