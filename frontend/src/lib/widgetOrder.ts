// Order of the Dashboard cards: pure functions (no React, no storage).

/** Normalizes a saved order against the default order:
 *  drops unknown and duplicate ids and inserts the new ids (which the saved
 *  list does not know) right after the id that precedes them by default. */
export function normalizeOrder<T extends string>(stored: unknown, defaults: readonly T[]): T[] {
  const known = new Set<string>(defaults);
  const result: T[] = [];
  const seen = new Set<string>();
  if (Array.isArray(stored)) {
    for (const id of stored) {
      if (typeof id === 'string' && known.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id as T);
      }
    }
  }
  defaults.forEach((id, defaultIndex) => {
    if (seen.has(id)) return;
    let insertAt = 0;
    for (let i = defaultIndex - 1; i >= 0; i -= 1) {
      const at = result.indexOf(defaults[i]);
      if (at !== -1) {
        insertAt = at + 1;
        break;
      }
    }
    result.splice(insertAt, 0, id);
    seen.add(id);
  });
  return result;
}

/** Swaps the id with its neighbour in the given direction (-1 up, 1 down). At the
 *  ends or with an unknown id returns the same order (copy). */
export function moveItem<T>(order: readonly T[], id: T, direction: -1 | 1): T[] {
  const from = order.indexOf(id);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Default order (copy, so the constant array is never exposed). */
export function resetOrder<T>(defaults: readonly T[]): T[] {
  return [...defaults];
}

export function isDefaultOrder<T>(order: readonly T[], defaults: readonly T[]): boolean {
  return order.length === defaults.length && order.every((id, i) => id === defaults[i]);
}
