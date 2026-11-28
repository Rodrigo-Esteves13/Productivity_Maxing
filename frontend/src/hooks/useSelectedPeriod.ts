import { useAcademic } from '../context/useAcademic';

const PICK_PERIOD_KEY = 'f7Tasks.pickPeriod';

// Para paginas que mostram um so periodo (boletim, revisao): o escolhido no
// seletor global. Com "ver todos os periodos" ou "sem programa" nao ha um,
// e `emptyKey` pede para escolher; sem periodos nenhuns fica `noPeriodKey`.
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
