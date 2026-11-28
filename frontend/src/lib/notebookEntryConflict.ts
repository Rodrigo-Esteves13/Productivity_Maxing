import { HTTP_CONFLICT, getApiCode, getHttpStatus } from './httpError';
import type { NotebookEntry } from '../types/models';

// Same code as NOTEBOOK_ENTRY_CONFLICT_CODE in the backend (notebook.service.ts).
export const NOTEBOOK_ENTRY_CONFLICT_CODE = 'NOTEBOOK_ENTRY_CONFLICT';

/**
 * Saving on top of an old version: someone (co-owner, another tab) saved
 * the entry after it was opened here. Carries the current server version
 * so the user chooses between theirs and the other one.
 */
export class EntryConflictError extends Error {
  readonly current: NotebookEntry;

  constructor(current: NotebookEntry) {
    super('Notebook entry conflict');
    this.current = current;
    this.name = 'EntryConflictError';
  }
}

/** The current version the backend put in the 409 body, or null if not that 409. */
export function parseEntryConflict<T = NotebookEntry>(error: unknown): T | null {
  if (getHttpStatus(error) !== HTTP_CONFLICT || getApiCode(error) !== NOTEBOOK_ENTRY_CONFLICT_CODE) return null;
  const current = (error as { response?: { data?: { current?: unknown } } }).response?.data?.current;
  return current && typeof current === 'object' ? (current as T) : null;
}
