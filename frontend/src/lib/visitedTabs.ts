/**
 * Tabs already opened (F-15): they stay mounted, hidden, so you can go back to
 * them without a skeleton. Returns the same list when nothing changes.
 */
export function addVisitedTab<T>(visited: readonly T[], tab: T): readonly T[] {
  return visited.includes(tab) ? visited : [...visited, tab];
}
