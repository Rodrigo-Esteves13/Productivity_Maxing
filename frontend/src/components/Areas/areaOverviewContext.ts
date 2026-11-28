import { createContext, useContext } from 'react';
import type { AreaOverviewItem } from '../../lib/areaOverview';

// Per-course summary for the grid cards, without passing through each level
// (page, section, grid, card). Without a provider the card has only the basics.
export interface AreaOverviewContextValue {
  byAreaId: ReadonlyMap<string, AreaOverviewItem>;
  isLoading: boolean;
  failed: boolean;
  // Maximum of the active program's grading scale; null = no single scale (all view).
  gradeMax: number | null;
}

export const AreaOverviewContext = createContext<AreaOverviewContextValue>({
  byAreaId: new Map(),
  isLoading: false,
  failed: false,
  gradeMax: null,
});

export const useAreaOverviewContext = (): AreaOverviewContextValue => useContext(AreaOverviewContext);
