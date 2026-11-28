import { useSyncExternalStore } from 'react';
import { rawFetch } from '../api/client';

export type HealthStatus = 'checking' | 'ok' | 'down';

const POLL_INTERVAL_MS = 30000;
const REQUEST_TIMEOUT_MS = 5000;

// Pings the backend /health endpoint every X seconds.
// Note: we use rawFetch (not the axios `api` from api/client.ts) because we
// do not want to send the auth token or trigger the logout interceptor on
// 401/error - see the comment next to rawFetch for why this still goes
// through a shared helper instead of a loose fetch().
//
// State shared at module level: each page mounts its own Footer, and before
// each one pinged on mount (1-2 requests per navigation, each with a
// SELECT 1 on the DB). Now there is a single poll for the whole app, a
// result younger than 30s serves whoever mounts next, and it does not run
// with the tab hidden.
// Does not use useVisibleInterval: the timer lives in the module (a single
// one for all subscribers), outside any component lifecycle.
let status: HealthStatus = 'checking';
let lastCheckAt = 0;
let inFlight: Promise<void> | null = null;
let timer: number | undefined;
const listeners = new Set<() => void>();

function setStatus(next: HealthStatus) {
  if (next === status) return;
  status = next;
  listeners.forEach((listener) => listener());
}

function check(): Promise<void> {
  if (!inFlight) {
    inFlight = rawFetch('/health', { timeoutMs: REQUEST_TIMEOUT_MS })
      .then((response) => setStatus(response.ok ? 'ok' : 'down'))
      .catch(() => setStatus('down'))
      .finally(() => {
        lastCheckAt = Date.now();
        inFlight = null;
      });
  }
  return inFlight;
}

function checkIfStale() {
  if (Date.now() - lastCheckAt >= POLL_INTERVAL_MS) void check();
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') checkIfStale();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    checkIfStale();
    timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

const getSnapshot = () => status;

export default function useHealthCheck(): HealthStatus {
  return useSyncExternalStore(subscribe, getSnapshot);
}
