import { useEffect, useState } from 'react';
import { getFinance, type FinanceOccurrence, type FinanceSummary } from '../api/financeService';
import { todayKey } from '../lib/dateKey';
import { mergeRenewalOccurrences, renewalSpilloverMonth } from '../lib/moneySnapshot';

interface MoneySnapshotState {
  data: FinanceSummary | null;
  /** Occurrences for the next renewal: current month + the next when the window crosses it. */
  renewalOccurrences: FinanceOccurrence[];
  isLoading: boolean;
  hasError: boolean;
}

const EMPTY: FinanceOccurrence[] = [];

// One request for the current month on mount and, only when today + renewal
// window crosses into the next month, a second request for that month (at
// most one extra). Failing the extra one does not hide the card. No refetch;
// ignores the response if the card has already left the screen.
export function useMoneySnapshot(): MoneySnapshotState {
  const [state, setState] = useState<MoneySnapshotState>({ data: null, renewalOccurrences: EMPTY, isLoading: true, hasError: false });

  useEffect(() => {
    let active = true;
    const today = todayKey();
    const spillover = renewalSpilloverMonth(today);
    Promise.all([
      getFinance(today.slice(0, 7)),
      spillover ? getFinance(spillover).catch(() => null) : Promise.resolve(null),
    ])
      .then(([data, next]) => {
        if (!active) return;
        const renewalOccurrences = mergeRenewalOccurrences(data.occurrences, next?.occurrences ?? null);
        setState({ data, renewalOccurrences, isLoading: false, hasError: false });
      })
      .catch(() => {
        if (active) setState({ data: null, renewalOccurrences: EMPTY, isLoading: false, hasError: true });
      });
    return () => {
      active = false;
    };
  }, []);

  return state;
}
