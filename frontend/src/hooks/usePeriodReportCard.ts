import { useCallback } from 'react';
import { getPeriodReportCard } from '../api/academicService';
import type { PeriodReportCard } from '../types/models';
import { useLoadOnce } from './useLoadOnce';

const NO_PERIOD = async (): Promise<PeriodReportCard | null> => null;

// Boletim do periodo escolhido. Sem periodo (ainda a carregar o contexto)
// nao pede nada.
export function usePeriodReportCard(periodId: string | null) {
  const fetcher = useCallback(
    () => (periodId ? getPeriodReportCard(periodId) : NO_PERIOD()),
    [periodId],
  );
  const { data, isLoading, error, reload } = useLoadOnce(fetcher);
  // Ao mudar de periodo o useLoadOnce mantem o boletim anterior ate o novo
  // chegar: nunca o mostrar com o nome de outro periodo.
  const card = data && data.periodId === periodId ? data : null;
  const isPending = periodId !== null && !card && !error;
  return { card, isLoading: isLoading || isPending, error, reload };
}
