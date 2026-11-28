import type { NotebookTable } from '../../../types/models';
import { translateNow } from '../../../i18n/translate';
import { toLocalDateKey } from '../../../lib/dateKey';
import { detectLanguage } from '../../../i18n/storage';

// Must match @MaxLength(50000) on textContent in the backend
// DTO (upsert-notebook-entry.dto.ts). Used here only to show the
// counter/warning before the user tries to save, the backend is still
// the validation that really counts.
export const MAX_TEXT_CONTENT_LENGTH = 50000;

export const MAX_PHOTO_SIZE = 8 * 1024 * 1024;
export const ACCEPTED_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// Same limit/list the backend actually enforces (see
// ATTACHMENT_MAX_SIZE_BYTES/ATTACHMENT_BINARY_MIME_TO_EXT/
// ATTACHMENT_TEXT_EXTENSIONS in notebook.service.ts). This here is only
// to give early feedback without spending a request; the validation that matters
// (magic bytes / binary content detection) is always done in the backend.
export const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_ENTRY = 10;
export const ACCEPTED_ATTACHMENT_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.pptx',
  '.xlsx',
  '.zip',
  '.py',
  '.txt',
  '.md',
  '.json',
  '.csv',
];

export const MAX_TABLE_ROWS = 30;
export const MAX_TABLE_COLS = 12;

// Style of the small editor fields (class #, date, link label/URL).
export const SMALL_INPUT_CLASS =
  'rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 text-xs text-neutral-100 placeholder-neutral-600 focus:border-violet-500 focus:outline-none';

// LOCAL day of the entry (what the list shows). Cutting the ISO gave the UTC day:
// a note at 22:30 in Sao Paulo or at 08:00 in Tokyo landed on the wrong day
// and the first autosave saved that wrong day (C-05).
export function toDateInputValue(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : toLocalDateKey(date);
}

// Date of a new entry: today's local noon, same as what the editor
// saves (`${dia}T12:00:00`), so the day does not jump with UTC rounding.
export function newEntryDateIso(now: Date = new Date()): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).toISOString();
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function createEmptyTable(rows: number, cols: number): NotebookTable {
  const safeRows = Math.min(Math.max(rows, 1), MAX_TABLE_ROWS);
  const safeCols = Math.min(Math.max(cols, 1), MAX_TABLE_COLS);
  return {
    id: crypto.randomUUID(),
    rows: Array.from({ length: safeRows }, () => Array.from({ length: safeCols }, () => '')),
  };
}

// Accepts "example.com" without forcing "https://". The backend
// requires an explicit protocol (@IsUrl), so it is completed here.
export function withProtocol(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

// Same rules as @IsUrl({ protocols: ['http', 'https'], require_protocol:
// true }) + @MaxLength(2000) of UsefulLinkDto in the backend. Without this a link
// the backend rejects would enter the list and, from then on, every autosave of the
// whole entry failed with "Could not save", without saying why.
const LINK_URL_MAX_LENGTH = 2000;
const TLD_PATTERN = /^([a-z¡-￿]{2,}|xn--[a-z0-9-]{2,})$/i;
const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

/** URL ready to save (with protocol), or null if the backend would reject it. */
export function toLinkUrl(raw: string): string | null {
  const url = withProtocol(raw.trim());
  if (url.length > LINK_URL_MAX_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (IPV4_PATTERN.test(parsed.hostname)) return url;
  const labels = parsed.hostname.split('.');
  if (labels.length < 2 || labels.some((label) => label === '')) return null;
  return TLD_PATTERN.test(labels[labels.length - 1]) ? url : null;
}

// Before this, a save error (e.g. textContent > 50000 characters, or
// a 403 from an out of sync CSRF token) disappeared silently:
// isSaving went back to false and it looked saved, without saving anything.
export function describeSaveError(status: number | undefined, textLength: number): string {
  if (status === 400 && textLength > MAX_TEXT_CONTENT_LENGTH) {
    const lang = detectLanguage();
    return translateNow('notebook.err.tooLong', { length: textLength.toLocaleString(lang), max: MAX_TEXT_CONTENT_LENGTH.toLocaleString(lang) });
  }
  if (status === 403) return translateNow('notebook.err.csrf');
  return translateNow('notebook.err.save');
}

// Quick file validators: return the error message, or null if
// the file is fine. They only serve to spare a request to the server.
export function validatePhoto(file: File): string | null {
  if (!ACCEPTED_PHOTO_TYPES.includes(file.type)) return translateNow('notebook.err.photoType');
  if (file.size > MAX_PHOTO_SIZE) return translateNow('notebook.err.photoSize');
  return null;
}

export function validateAttachment(file: File, currentCount: number): string | null {
  const claimedExt = file.name.includes('.') ? `.${file.name.split('.').pop()!.toLowerCase()}` : '';
  if (!ACCEPTED_ATTACHMENT_EXTENSIONS.includes(claimedExt)) {
    return `Allowed: ${ACCEPTED_ATTACHMENT_EXTENSIONS.join(', ')}`;
  }
  if (file.size > MAX_ATTACHMENT_SIZE) return translateNow('notebook.err.fileSize');
  if (currentCount >= MAX_ATTACHMENTS_PER_ENTRY) {
    return translateNow('notebook.err.maxFiles', { max: MAX_ATTACHMENTS_PER_ENTRY });
  }
  return null;
}
