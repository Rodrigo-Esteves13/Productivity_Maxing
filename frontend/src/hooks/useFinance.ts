import { useCallback, useEffect, useRef, useState } from 'react';
import { getHttpStatus } from '../lib/httpError';
import {
  HTTP_CONFLICT,
  HTTP_TOO_MANY_REQUESTS,
  addFinanceOwedPayment,
  createFinanceAccount,
  createFinanceEntry,
  createFinanceGoal,
  createFinanceHolding,
  bulkDeleteFinanceEntries,
  deleteFinanceAccount,
  restoreFinanceAccount,
  restoreFinanceEntries,
  deleteFinanceGoal,
  deleteFinanceHolding,
  getFinance,
  getFinanceOwedPayments,
  refreshFinanceHoldings,
  updateFinanceAccount,
  updateFinanceEntry,
  updateFinanceGoal,
  updateFinanceHolding,
  updateFinanceSettings,
  undoFinanceOwedPayment,
  type FinanceAccountInput,
  type FinanceEntryInput,
  type FinanceGoalInput,
  type FinanceOwedPaymentRow,
  type FinanceHoldingInput,
  type FinanceHoldingUpdate,
  type FinanceSettings,
  type FinanceSummary,
} from '../api/financeService';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';
import { KEY_CONFLICT, type SubmitOutcome } from '../lib/idempotency';
import { accountToInput, goalToInput, holdingToInput, isUndoGone, undoResultKey } from '../lib/financeUndo';
import { newRequestId } from '../lib/idempotency';
import { useUndoableDelete } from './useUndoableDelete';

// Finance tab of a month. After each change requests the summary again: sums,
// balances and projections are computed in the backend.
export function useFinance(month: string) {
  const { notify } = useFeedback();
  const offerUndoDelete = useUndoableDelete();
  const [loaded, setLoaded] = useState<{ month: string; summary: FinanceSummary } | null>(null);
  const [error, setError] = useState(false);
  // Most recent request wins: an old month responding late does not overwrite
  // the current one.
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  // Data only of the requested month: when changing month it becomes null
  // (skeleton) instead of showing the previous month values under the new
  // title.
  const data = loaded && loaded.month === month ? loaded.summary : null;
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Changes on each write, so analytics requests the data again.
  const [version, setVersion] = useState(0);
  // Only changes when a write may touch debts/payments (not on every write).
  const [owedVersion, setOwedVersion] = useState(0);

  const reload = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    try {
      const summary = await getFinance(month, controller.signal);
      if (requestId !== requestIdRef.current) return;
      setLoaded({ month, summary });
      setError(false);
    } catch {
      if (requestId !== requestIdRef.current || controller.signal.aborted) return;
      setError(true);
    }
  }, [month]);

  useEffect(() => {
    void reload();
    return () => controllerRef.current?.abort();
  }, [reload]);

  // History of received payments; only requests again when debts change (owedVersion).
  const [owedPayments, setOwedPayments] = useState<FinanceOwedPaymentRow[]>([]);
  useEffect(() => {
    let active = true;
    getFinanceOwedPayments()
      .then((rows) => {
        if (active) setOwedPayments(rows);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [owedVersion]);

  // true when it went well (so the form clears).
  // `quiet`: no success toast (delete already shows its own, with Undo).
  const run = useCallback(
    async (action: () => Promise<unknown>, touchesDebts = false, quiet = false): Promise<boolean> => {
      try {
        await action();
        await reload();
        setVersion((v) => v + 1);
        if (touchesDebts) setOwedVersion((v) => v + 1);
        if (!quiet) notify(translateNow('quickWins.financeSaved'), 'success');
        return true;
      } catch {
        notify(translateNow('finance.saveError'), 'error');
        return false;
      }
    },
    [notify, reload],
  );

  // Creation with Idempotency-Key: 409 (key already used) is not an error for
  // the person, returns KEY_CONFLICT so the form generates a new key and
  // retries.
  const runCreate = useCallback(
    async (action: () => Promise<unknown>): Promise<SubmitOutcome> => {
      try {
        await action();
        await reload();
        setVersion((v) => v + 1);
        notify(translateNow('quickWins.financeSaved'), 'success');
        return true;
      } catch (err) {
        if (getHttpStatus(err) === HTTP_CONFLICT) return KEY_CONFLICT;
        notify(translateNow('finance.saveError'), 'error');
        return false;
      }
    },
    [notify, reload],
  );

  // Partial payment: 409 here means "the debt changed" (another tab already
  // paid), not a spent key, so it does NOT retry with a new key; reloads and
  // warns.
  const runPayment = useCallback(
    async (action: () => Promise<unknown>): Promise<boolean> => {
      try {
        await action();
        await reload();
        setVersion((v) => v + 1);
        setOwedVersion((v) => v + 1);
        notify(translateNow('quickWins.financeSaved'), 'success');
        return true;
      } catch (err) {
        const changed = getHttpStatus(err) === HTTP_CONFLICT;
        if (changed) {
          await reload();
          setVersion((v) => v + 1);
          setOwedVersion((v) => v + 1);
        }
        notify(translateNow(changed ? 'financeFixes.owed.conflict' : 'finance.saveError'), 'error');
        return false;
      }
    },
    [notify, reload],
  );

  // Undo payment: the error propagates so the confirmation dialog shows it.
  // 404 (already undone in another tab) also reloads the list.
  const undoOwedPayment = useCallback(
    async (paymentId: string): Promise<void> => {
      try {
        const result = await undoFinanceOwedPayment(paymentId);
        await reload();
        setVersion((v) => v + 1);
        setOwedVersion((v) => v + 1);
        const key = undoResultKey(result);
        notify(translateNow(key), key === 'financeUndo.done' ? 'success' : 'info');
      } catch (err) {
        if (isUndoGone(err)) {
          await reload();
          setVersion((v) => v + 1);
          setOwedVersion((v) => v + 1);
        }
        throw err;
      }
    },
    [notify, reload],
  );

  // 429 = the price request limit; its own message instead of the generic error.
  const refreshPrices = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const result = await refreshFinanceHoldings();
      await reload();
      setVersion((v) => v + 1);
      if (result.failed.length > 0) notify(translateNow('finance.refreshPartial', { symbols: result.failed.join(', ') }), 'error');
    } catch (err) {
      const limited = getHttpStatus(err) === HTTP_TOO_MANY_REQUESTS;
      notify(translateNow(limited ? 'finance.refreshRateLimited' : 'finance.refreshError'), 'error');
    } finally {
      setIsRefreshing(false);
    }
  }, [notify, reload]);

  const refresh = useCallback(async () => {
    await reload();
    setVersion((v) => v + 1);
    setOwedVersion((v) => v + 1);
  }, [reload]);

  // Deletes and offers Undo (recreates the record with the same data).
  const removeWithUndo = useCallback(
    async <T,>(
      action: () => Promise<T>,
      message: (removed: T) => string,
      restore: (removed: T) => Promise<unknown>,
      touchesDebts = false,
    ) => {
      let result: { removed: T } | null = null;
      const done = await run(
        async () => {
          result = { removed: await action() };
        },
        touchesDebts,
        true,
      );
      const outcome = result as { removed: T } | null;
      if (done && outcome) {
        offerUndoDelete({
          message: message(outcome.removed),
          restore: () => restore(outcome.removed),
          onRestored: () => void refresh(),
        });
      }
      return done;
    },
    [run, offerUndoDelete, refresh],
  );

  // One or several transactions; the backend returns what is needed to undo
  // (including the links to debt payments).
  const removeEntries = (ids: string[]) =>
    removeWithUndo(
      () => bulkDeleteFinanceEntries(ids),
      (removed) => {
        if (removed.length > 1) return translateNow('f7money.entriesDeleted', { count: removed.length });
        return translateNow(removed[0]?.frequency ? 'ux4fin.undo.rule' : 'undoDelete.finance');
      },
      restoreFinanceEntries,
      true,
    );

  return {
    data,
    error,
    /** Requests the current month again ("Tentar de novo" button). */
    retry: reload,
    version,
    owedPayments,
    isRefreshing,
    refreshPrices,
    // After a write made outside these actions (CSV import).
    refresh,
    saveSettings: (changes: Partial<FinanceSettings>) => run(() => updateFinanceSettings(changes)),
    addEntry: (input: FinanceEntryInput, key: string) => runCreate(() => createFinanceEntry(input, key)),
    updateEntry: (id: string, changes: Partial<FinanceEntryInput>) =>
      run(() => updateFinanceEntry(id, changes), true),
    addOwedPayment: (id: string, payment: { amountCents: number; paidAt: string }, key?: string) =>
      runPayment(() => addFinanceOwedPayment(id, payment, key)),
    undoOwedPayment,
    removeEntry: (id: string) => removeEntries([id]),
    removeEntries,
    addAccount: (input: FinanceAccountInput, key: string) => runCreate(() => createFinanceAccount(input, key)),
    updateAccount: (id: string, changes: Partial<FinanceAccountInput>) => run(() => updateFinanceAccount(id, changes)),
    removeAccount: async (id: string) => {
      const account = data?.accounts.find((a) => a.id === id);
      if (!account) return run(() => deleteFinanceAccount(id));
      return removeWithUndo(
        () => deleteFinanceAccount(id),
        () => translateNow('f7money.accountDeleted'),
        (links) => restoreFinanceAccount(id, accountToInput(account), links),
      );
    },
    addHolding: (input: FinanceHoldingInput, key: string) => runCreate(() => createFinanceHolding(input, key)),
    updateHolding: (id: string, changes: FinanceHoldingUpdate) => run(() => updateFinanceHolding(id, changes)),
    removeHolding: async (id: string) => {
      const holding = data?.holdings.find((h) => h.id === id);
      if (!holding) return run(() => deleteFinanceHolding(id));
      return removeWithUndo(
        () => deleteFinanceHolding(id),
        () => translateNow('f7money.holdingDeleted'),
        () => createFinanceHolding(holdingToInput(holding), newRequestId()),
      );
    },
    addGoal: (input: FinanceGoalInput, key: string) => runCreate(() => createFinanceGoal(input, key)),
    updateGoal: (id: string, changes: Partial<FinanceGoalInput>) => run(() => updateFinanceGoal(id, changes)),
    removeGoal: async (id: string) => {
      const goal = data?.goals.find((g) => g.id === id);
      if (!goal) return run(() => deleteFinanceGoal(id));
      return removeWithUndo(
        () => deleteFinanceGoal(id),
        () => translateNow('ux4fin.undo.goal'),
        () => createFinanceGoal(goalToInput(goal), newRequestId()),
      );
    },
  };
}

export type FinanceActions = ReturnType<typeof useFinance>;
