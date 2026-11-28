// Appends pasted/typed text to a block list (processes, domains).
// Accepts several values separated by comma or newline; returns the new list
// and what was left out (duplicate or invalid) to warn about.

export type BlockListRejectReason = 'invalid' | 'duplicate';

export interface BlockListReject {
  value: string;
  reason: BlockListRejectReason;
}

export interface BlockListAddResult {
  next: string[];
  added: string[];
  rejected: BlockListReject[];
}

const LIST_SEPARATOR = /[,\n\r]+/;

export function hasListSeparator(raw: string): boolean {
  return LIST_SEPARATOR.test(raw.trim());
}

export function addToBlockList(
  items: readonly string[],
  raw: string,
  normalize?: (value: string) => string | null,
): BlockListAddResult {
  const seen = new Set(items);
  const added: string[] = [];
  const rejected: BlockListReject[] = [];
  for (const part of raw.split(LIST_SEPARATOR)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const value = normalize ? normalize(trimmed) : trimmed;
    if (!value) {
      rejected.push({ value: trimmed, reason: 'invalid' });
    } else if (seen.has(value)) {
      rejected.push({ value, reason: 'duplicate' });
    } else {
      seen.add(value);
      added.push(value);
    }
  }
  return { next: [...items, ...added], added, rejected };
}
