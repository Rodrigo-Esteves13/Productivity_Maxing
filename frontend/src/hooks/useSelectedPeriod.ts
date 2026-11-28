import { useAcademic } from '../context/useAcademic';

const PICK_PERIOD_KEY = 'f7Tasks.pickPeriod';

// For pages that show a single period (report card, review): the one chosen in
// the global selector. With "view all periods" or "no program" there is none,
// and `emptyKey` asks to choose; with no periods at all it is `noPeriodKey`.
export function useSelectedPeriod(noPeriodKey: string) {
  const { periods, activePeriod, isViewingAllPeriods, isViewingAllPrograms, isLoading } = useAcademic();
  const isAggregated = isViewingAllPeriods || isViewingAllPrograms;
  const period = isAggregated ? null : activePeriod;
  const hasChoice = isViewingAllPrograms || periods.length > 0;
  return {
    period,
    periodId: period?.id ?? null,
    emptyKey: hasChoice ? PICK_PERIOD_KEY : noPeriodKey,
    isLoading,
  };
}
