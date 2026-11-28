// Minimum visible rows for row `index` to appear in a list revealed in
// blocks: rounds to the whole block. 0 without a chosen row.
export function minVisibleForIndex(index: number, pageSize: number): number {
  return index < 0 ? 0 : Math.ceil((index + 1) / pageSize) * pageSize;
}
