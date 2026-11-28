// Manual order of Areas (drag on the Areas page). Stored only as a list
// of ids: Areas not in the list (new) go at the end, in the order they
// already came in, and ids of deleted Areas are simply ignored.
export function sortByAreaOrder<T extends { id: string }>(items: T[], order: string[]): T[] {
  if (order.length === 0) return items;
  const rank = new Map(order.map((id, index) => [id, index]));
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ra = rank.get(a.item.id) ?? order.length + a.index;
      const rb = rank.get(b.item.id) ?? order.length + b.index;
      return ra - rb;
    })
    .map(({ item }) => item);
}

// Puts `draggedId` where `targetId` is now, within the full current order
// (`currentIds`, already sorted). Returns the new list of ids.
export function moveAreaId(currentIds: string[], draggedId: string, targetId: string): string[] {
  if (draggedId === targetId) return currentIds;
  const next = currentIds.filter((id) => id !== draggedId);
  const targetIndex = next.indexOf(targetId);
  if (targetIndex === -1 || !currentIds.includes(draggedId)) return currentIds;
  const draggedIndex = currentIds.indexOf(draggedId);
  const insertAt = draggedIndex < currentIds.indexOf(targetId) ? targetIndex + 1 : targetIndex;
  next.splice(insertAt, 0, draggedId);
  return next;
}
