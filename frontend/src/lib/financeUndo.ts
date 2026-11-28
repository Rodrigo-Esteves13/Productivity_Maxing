import {
  HTTP_CONFLICT,
  HTTP_NOT_FOUND,
  HTTP_TOO_MANY_REQUESTS,
  type FinanceAccount,
  type FinanceAccountInput,
  type FinanceGoal,
  type FinanceGoalInput,
  type FinanceHolding,
  type FinanceHoldingInput,
  type FinanceOwedPaymentUndoResult,
} from '../api/financeService';

// Undo a partial payment: which message (i18n key) to show. Pure.

const statusOf = (err: unknown): number | undefined => {
  const status = (err as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === 'number' ? status : undefined;
};

/** DELETE error: 404 already undone, 409 debt already received, 429 limit. */
export function undoErrorKey(err: unknown): string {
  switch (statusOf(err)) {
    case HTTP_NOT_FOUND:
      return 'financeUndo.notFound';
    case HTTP_CONFLICT:
      return 'financeUndo.conflict';
    case HTTP_TOO_MANY_REQUESTS:
      return 'financeUndo.rateLimited';
    default:
      return 'financeUndo.error';
  }
}

/** true when the request no longer exists (another tab undid it): reload. */
export const isUndoGone = (err: unknown): boolean => statusOf(err) === HTTP_NOT_FOUND;

/** Success message: warns when the entry or the debt was not found. */
export function undoResultKey(result: FinanceOwedPaymentUndoResult): string {
  if (!result.incomeEntryRemoved && !result.debtRestored) return 'financeUndo.doneOnlyPayment';
  if (!result.incomeEntryRemoved) return 'financeUndo.doneNoIncome';
  if (!result.debtRestored) return 'financeUndo.doneNoDebt';
  return 'financeUndo.done';
}

// Data to recreate a deleted account.
export function accountToInput(account: FinanceAccount): FinanceAccountInput {
  return { name: account.name, type: account.type, balanceCents: account.balanceCents, currency: account.currency };
}

// Data to recreate a deleted goal.
export function goalToInput(goal: FinanceGoal): FinanceGoalInput {
  return {
    kind: goal.kind,
    name: goal.name,
    targetCents: goal.targetCents,
    savedCents: goal.savedCents,
    deadline: goal.deadline ? goal.deadline.slice(0, 10) : null,
    monthlyPlanCents: goal.monthlyPlanCents,
  };
}

// Data to recreate a deleted investment, with the total cost (the average
// cost comes from it). A price without currency was typed by hand and also comes back.
export function holdingToInput(holding: FinanceHolding): FinanceHoldingInput {
  const manualPrice = holding.priceCurrency === null ? holding.lastPriceCents : null;
  return {
    symbol: holding.symbol,
    name: holding.name,
    accountId: holding.accountId,
    quantity: holding.quantity,
    costBasisCents: holding.costBasisCents,
    ...(manualPrice ? { priceCents: manualPrice } : {}),
  };
}
