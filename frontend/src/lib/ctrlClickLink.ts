import type { MouseEvent } from 'react';

// Ctrl+click (Cmd+click on Mac) on a link typed in a text box opens it
// in a new tab, as in code editors. Only http(s): no javascript:,
// data: or local files.
const SAFE_PROTOCOLS = new Set(['http:', 'https:']);
const WWW_PREFIX = 'www.';
// Punctuation that tends to stick to the end of a link in a sentence.
const TRAILING_PUNCTUATION = /[).,;:!?'"\]>]+$/;
const LEADING_PUNCTUATION = /^[(<["']+/;

// Link (normalized) at position `index` of the text, or null.
export function linkAt(text: string, index: number): string | null {
  if (index < 0 || index > text.length) return null;
  let start = index;
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
  let end = index;
  while (end < text.length && !/\s/.test(text[end])) end += 1;
  const token = text.slice(start, end).replace(LEADING_PUNCTUATION, '').replace(TRAILING_PUNCTUATION, '');
  if (!token) return null;
  const candidate = token.toLowerCase().startsWith(WWW_PREFIX) ? `https://${token}` : token;
  try {
    const url = new URL(candidate);
    return SAFE_PROTOCOLS.has(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

export function openLinkOnModClick(event: MouseEvent<HTMLTextAreaElement | HTMLInputElement>): boolean {
  if (!(event.ctrlKey || event.metaKey)) return false;
  const field = event.currentTarget;
  const url = linkAt(field.value, field.selectionStart ?? -1);
  if (!url) return false;
  event.preventDefault();
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}
