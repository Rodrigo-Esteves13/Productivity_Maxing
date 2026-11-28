import { useMemo } from 'react';
import type { Area } from '../types/models';

// id -> Area map, recalculated only when the list changes. Six Dashboard
// cards built their own Map on every render.
export function useAreaLookup(areas: Area[]): Map<string, Area> {
  return useMemo(() => new Map(areas.map((area) => [area.id, area])), [areas]);
}
