import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { loadFullForActiveLanguage } from '../i18n/dictionaries';

export type PreloadableComponent<P extends object> = LazyExoticComponent<ComponentType<P>> & {
  // Downloads (and evaluates) the chunk before it is needed: hovering a link,
  // browser idle time. Calling several times makes a single request.
  preload: () => Promise<unknown>;
};

// React.lazy with preload(): the page or heavy component is already ready
// when the person clicks, instead of showing the skeleton while the JS arrives.
// If the import fails (network), the next attempt requests the chunk again.
//
// Also waits for the WHOLE language dictionary (F-43): I18nProvider only
// guarantees the core, and the keys of code loaded here are in the rest
// (scripts/i18n-split.ts relies on this wait). Chunk and dictionary download
// in parallel.
export function lazyWithPreload<P extends object>(
  factory: () => Promise<{ default: ComponentType<P> }>,
): PreloadableComponent<P> {
  let pending: Promise<{ default: ComponentType<P> }> | null = null;
  const load = () => {
    pending ??= Promise.all([factory(), loadFullForActiveLanguage()])
      .then(([module]) => module)
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
    return pending;
  };
  return Object.assign(lazy(load), { preload: load });
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

// Slow network or "data saver" on: no speculative downloads.
export function canPrefetch(): boolean {
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (!connection) return true;
  return !connection.saveData && !/(^|-)2g$/.test(connection.effectiveType ?? '');
}

// Runs `task` when the browser is idle (Safari has no
// requestIdleCallback: uses a short timeout). Returns the cancellation.
export function whenIdle(task: () => void, timeoutMs = 2000): () => void {
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(task, { timeout: timeoutMs });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(task, timeoutMs);
  return () => clearTimeout(id);
}
