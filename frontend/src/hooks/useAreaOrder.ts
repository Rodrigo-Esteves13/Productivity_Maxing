import { useCallback } from 'react';
import { moveAreaId, sortByAreaOrder } from '../lib/areaOrder';
import { ACCOUNT_SCOPED_KEYS, accountStorageKey } from '../lib/storageKeys';
import { usePersistedState, type PersistedCodec } from './usePersistedState';

const NO_ORDER: string[] = [];

const CODEC: PersistedCodec<string[]> = {
  parse: (raw) => {
    if (!raw) return NO_ORDER;
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.every((id) => typeof id === 'string') ? parsed : NO_ORDER;
    } catch {
      return NO_ORDER;
    }
  },
  serialize: (order) => (order.length === 0 ? null : JSON.stringify(order)),
};

// Manual order of the Areas, only in this browser and per account (same
// pattern as useTasksTableColumnOrder). Used on the Areas page (where you
// drag) and in the Area selectors of the task form and the Dashboard
// filters.
export function useAreaOrder() {
  const [order, setOrder] = usePersistedState(accountStorageKey(ACCOUNT_SCOPED_KEYS.areaOrder), CODEC);

  const sortAreas = useCallback(<T extends { id: string }>(items: T[]) => sortByAreaOrder(items, order), [order]);

  // `currentIds`: all Areas in the order they are being shown.
  const moveArea = useCallback((currentIds: string[], draggedId: string, targetId: string) => {
    setOrder(moveAreaId(currentIds, draggedId, targetId));
  }, [setOrder]);

  const resetOrder = useCallback(() => setOrder(NO_ORDER), [setOrder]);

  return { sortAreas, moveArea, resetOrder, isCustom: order.length > 0 };
}
