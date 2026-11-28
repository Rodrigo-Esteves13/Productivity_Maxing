// Reordering task types with up/down. The `order` field may have ties
// (all at 0), so the swap is done on the position in the sorted list and only
// returns the items whose `order` actually changes.

export interface OrderedItem {
  id: string;
  order: number;
}

export type MoveDirection = 'up' | 'down';

export interface OrderUpdate {
  id: string;
  order: number;
}

const MOVE_STEP: Record<MoveDirection, number> = { up: -1, down: 1 };

/** List sorted by `order` (stable: ties keep the received order). */
export function sortByOrder<T extends OrderedItem>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

/** true if the item can move in that direction within the sorted list. */
export function canMove(items: readonly OrderedItem[], id: string, direction: MoveDirection): boolean {
  const sorted = sortByOrder(items);
  const index = sorted.findIndex((item) => item.id === id);
  if (index < 0) return false;
  const target = index + MOVE_STEP[direction];
  return target >= 0 && target < sorted.length;
}

/** New `order` values (= position) after moving `id` one place; only those that change. */
export function moveUpdates(items: readonly OrderedItem[], id: string, direction: MoveDirection): OrderUpdate[] {
  if (!canMove(items, id, direction)) return [];
  const sorted = sortByOrder(items);
  const from = sorted.findIndex((item) => item.id === id);
  const to = from + MOVE_STEP[direction];
  const next = [...sorted];
  [next[from], next[to]] = [next[to], next[from]];
  const updates: OrderUpdate[] = [];
  next.forEach((item, position) => {
    if (item.order !== position) updates.push({ id: item.id, order: position });
  });
  return updates;
}
