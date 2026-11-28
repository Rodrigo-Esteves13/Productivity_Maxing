const GAP_PX = 16;

// Places each item in the shortest column and stretches the LAST item of each
// column to the bottom of the container, so both columns end at the same
// height. Only touches inline styles (never the React tree), so a card
// never changes parent nor is remounted: the state and data each card
// already loaded are kept. With stretchLast=false the columns end
// where they end (settings forms ended up with a stretched empty bottom).
export function layoutTwoColumns(container: HTMLElement, stretchLast = true): void {
  const items = Array.from(container.children) as HTMLElement[];
  const columnWidth = (container.clientWidth - GAP_PX) / 2;

  container.style.position = 'relative';

  // First the width and natural height of all, only then measure:
  // the height of a card depends on the width (text wraps).
  for (const item of items) {
    item.style.position = 'absolute';
    item.style.width = `${columnWidth}px`;
    item.style.height = '';
  }

  const columnBottoms = [0, 0];
  const lastInColumn: (HTMLElement | null)[] = [null, null];
  const tops = new Map<HTMLElement, number>();

  for (const item of items) {
    const height = item.offsetHeight;
    // Cards without data render empty (display:none): they take no space.
    if (height === 0) continue;

    const column = columnBottoms[0] <= columnBottoms[1] ? 0 : 1;
    const top = columnBottoms[column];
    item.style.left = `${column * (columnWidth + GAP_PX)}px`;
    item.style.top = `${top}px`;
    tops.set(item, top);

    columnBottoms[column] = top + height + GAP_PX;
    lastInColumn[column] = item;
  }

  const totalHeight = Math.max(0, Math.max(...columnBottoms) - GAP_PX);
  container.style.height = `${totalHeight}px`;

  if (!stretchLast) return;
  for (const item of lastInColumn) {
    if (item) item.style.height = `${totalHeight - (tops.get(item) ?? 0)}px`;
  }
}

// With a single column it returns to the normal browser flow (flex column).
export function resetToFlow(container: HTMLElement): void {
  container.style.position = '';
  container.style.height = '';
  for (const item of Array.from(container.children) as HTMLElement[]) {
    item.style.cssText = '';
  }
}
