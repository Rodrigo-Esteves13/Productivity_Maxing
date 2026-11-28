import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import ErrorState from '../components/UI/ErrorState';
import CardGridSkeleton from '../components/UI/CardGridSkeleton';
import IconButton from '../components/UI/IconButton';
import Button from '../components/UI/Button';
import { ChevronLeftIcon, ChevronRightIcon } from '../components/UI/Icons';
import FinanceBalances from '../components/Finance/FinanceBalances';
import FinanceOverview from '../components/Finance/FinanceOverview';
import FinanceAccounts from '../components/Finance/FinanceAccounts';
import FinanceEntries from '../components/Finance/FinanceEntries';
import FinanceHoldings from '../components/Finance/FinanceHoldings';
import FinanceAnalytics from '../components/Finance/FinanceAnalytics';
import FinanceGoals from '../components/Finance/FinanceGoals';
import FinanceOwed from '../components/Finance/FinanceOwed';
import FinanceExportButton from '../components/Finance/FinanceExportButton';
import FinanceImportButton from '../components/Finance/FinanceImportButton';
import FinancePrivacyToggle from '../components/Finance/FinancePrivacyToggle';
import PrivacyModeProvider from '../context/PrivacyModeProvider';
import { useMoneyText, usePrivacyMode } from '../hooks/usePrivacyMode';
import ConfirmActionDialog from '../components/ClassGroup/ConfirmActionDialog';
import { useConfirmAction } from '../hooks/useConfirmAction';
import { useFinance } from '../hooks/useFinance';
import useDocumentTitle from '../hooks/useDocumentTitle';
import type { FinanceAccount, FinanceEntry, FinanceEntryKind, FinanceGoal, FinanceHolding, FinanceOwedItem } from '../api/financeService';
import { monthKey, shiftMonth } from '../lib/money';
import { toLocalDateKey } from '../lib/dateKey';
import { useI18n } from '../i18n/useI18n';

// Shortcuts (command palette): /finance?add=expense|income|holding|account.
const ADD_PARAM = 'add';
// Command palette: /finance?privacy=toggle turns privacy mode on or off.
const PRIVACY_PARAM = 'privacy';
const PRIVACY_TOGGLE_VALUE = 'toggle';
const ADD_TARGETS: Record<string, { id: string; kind?: FinanceEntryKind }> = {
  expense: { id: 'finance-entry-amount', kind: 'EXPENSE' },
  income: { id: 'finance-entry-amount', kind: 'INCOME' },
  holding: { id: 'finance-holding-symbol' },
  account: { id: 'finance-accounts' },
};

// Personal finance: balances by account type, income and expenses, investments
// with up-to-date price, analytics and goals. Only records and adds up what the
// person types: it is not advice.
export default function Finance() {
  return (
    <PrivacyModeProvider>
      <FinanceContent />
    </PrivacyModeProvider>
  );
}

function FinanceContent() {
  const { t, lang } = useI18n();
  const moneyText = useMoneyText();
  const { toggle: togglePrivacy } = usePrivacyMode();
  const privacyHandled = useRef(false);
  useDocumentTitle(t('finance.title'));
  const currentMonth = monthKey(new Date());
  const [month, setMonth] = useState(currentMonth);
  const finance = useFinance(month);
  const { data, error } = finance;
  const confirm = useConfirmAction(t('finance.saveError'));
  const { request } = confirm;
  const currency = data?.settings.currency ?? 'EUR';
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialKind, setInitialKind] = useState<FinanceEntryKind | undefined>();

  // Requested shortcut: focuses the right field and clears the parameter.
  const addTarget = ADD_TARGETS[searchParams.get(ADD_PARAM) ?? ''];
  useEffect(() => {
    if (!addTarget || !data) return;
    setInitialKind(addTarget.kind);
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(addTarget.id);
      el?.scrollIntoView({ block: 'center' });
      el?.focus({ preventScroll: true });
    });
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete(ADD_PARAM);
      return next;
    }, { replace: true });
    return () => cancelAnimationFrame(frame);
  }, [addTarget, data, setSearchParams]);

  // Palette shortcut: toggles the mode once and clears the parameter.
  const privacyRequested = searchParams.get(PRIVACY_PARAM) === PRIVACY_TOGGLE_VALUE;
  useEffect(() => {
    if (!privacyRequested) {
      privacyHandled.current = false;
      return;
    }
    if (privacyHandled.current) return;
    privacyHandled.current = true;
    togglePrivacy();
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete(PRIVACY_PARAM);
      return next;
    }, { replace: true });
  }, [privacyRequested, togglePrivacy, setSearchParams]);

  const confirmDelete = useCallback(
    (title: string, message: string, run: () => Promise<boolean>) =>
      request({
        title,
        message,
        confirmLabel: t('common.delete'),
        tone: 'danger',
        run: async () => {
          // The failure already showed a toast in the hook; here it stops the dialog from closing as if it had worked.
          if (!(await run())) throw new Error('finance write failed');
        },
      }),
    [request, t],
  );

  const { removeEntry, removeEntries, removeGoal, removeAccount, removeHolding } = finance;
  const requestRemoveEntries = useCallback(
    (entries: FinanceEntry[]) =>
      confirmDelete(
        t('f7money.deleteSelectedTitle'),
        t(entries.some((e) => e.frequency) ? 'f7money.deleteSelectedRulesConfirm' : 'f7money.deleteSelectedConfirm', {
          count: entries.length,
        }),
        () => removeEntries(entries.map((e) => e.id)),
      ),
    [confirmDelete, removeEntries, t],
  );
  const requestRemoveEntry = useCallback(
    (entry: FinanceEntry) =>
      confirmDelete(
        t('finance.deleteEntry'),
        t(entry.frequency ? 'ux4fin.deleteRuleConfirm' : 'finance.deleteEntryConfirm', { amount: moneyText(entry.amountCents, currency) }),
        () => removeEntry(entry.id),
      ),
    [confirmDelete, removeEntry, t, currency, moneyText],
  );
  const requestRemoveOwed = useCallback(
    (item: FinanceOwedItem) =>
      confirmDelete(
        t('finance.owed.delete'),
        t('ux4fin.owedDeleteConfirm', { name: item.debtorName ?? item.note ?? t('finance.owed.someone') }),
        () => removeEntry(item.entryId),
      ),
    [confirmDelete, removeEntry, t],
  );
  const requestRemoveGoal = useCallback(
    (goal: FinanceGoal) => confirmDelete(t('finance.deleteGoal'), t('ux4fin.deleteGoalConfirm', { name: goal.name }), () => removeGoal(goal.id)),
    [confirmDelete, removeGoal, t],
  );
  const requestRemoveAccount = useCallback(
    (account: FinanceAccount) =>
      confirmDelete(t('finance.deleteAccount'), t('ux4fin.deleteAccountConfirm', { name: account.name }), () => removeAccount(account.id)),
    [confirmDelete, removeAccount, t],
  );
  const requestRemoveHolding = useCallback(
    (holding: FinanceHolding) =>
      confirmDelete(t('finance.deleteHolding'), t('ux4fin.deleteHoldingConfirm', { symbol: holding.symbol }), () => removeHolding(holding.id)),
    [confirmDelete, removeHolding, t],
  );

  const [year, monthIndex] = month.split('-').map(Number);
  const monthLabel = new Date(year, monthIndex - 1, 1).toLocaleDateString(lang, { month: 'long', year: 'numeric' });
  // New entries: today in the current month, day 1 in another month.
  const defaultDate = month === currentMonth ? toLocalDateKey(new Date()) : `${month}-01`;

  return (
    <PageLayout>
      <PageHeader title={t('finance.title')} description={t('finance.description')} />
      <p className="mb-6 rounded-lg border border-amber-800/50 bg-amber-900/10 p-3 text-sm text-amber-300">
        {t('finance.disclaimer')}
      </p>
      <div className="flex flex-wrap items-start gap-3">
        <FinancePrivacyToggle />
        <FinanceExportButton />
        <FinanceImportButton onImported={finance.refresh} />
      </div>
      <div className="mb-4 flex items-center gap-2">
        <IconButton label={t('finance.prevMonth')} onClick={() => setMonth((m) => shiftMonth(m, -1))}>
          <ChevronLeftIcon className="h-5 w-5" />
        </IconButton>
        <h2 className="min-w-40 text-center text-base font-semibold capitalize text-white">{monthLabel}</h2>
        <IconButton label={t('finance.nextMonth')} onClick={() => setMonth((m) => shiftMonth(m, 1))}>
          <ChevronRightIcon className="h-5 w-5" />
        </IconButton>
        {month !== currentMonth && (
          <Button type="button" variant="secondary" size="sm" onClick={() => setMonth(currentMonth)}>
            {t('ux4fin.currentMonth')}
          </Button>
        )}
      </div>
      {error && !data ? (
        <ErrorState message={t('finance.loadError')} onRetry={() => void finance.retry()} />
      ) : !data ? (
        <CardGridSkeleton cards={3} />
      ) : (
        <>
          {error && (
            <div className="mb-4">
              <ErrorState message={t('finance.loadError')} onRetry={() => void finance.retry()} />
            </div>
          )}
          <FinanceBalances summary={data} />
          <FinanceOverview key={data.settings.currency} summary={data} onSaveSettings={finance.saveSettings} />
          <FinanceHoldings
            holdings={data.holdings}
            accounts={data.accounts}
            currency={currency}
            isRefreshing={finance.isRefreshing}
            onRefresh={() => void finance.refreshPrices()}
            onAdd={finance.addHolding}
            onUpdate={finance.updateHolding}
            onRemove={requestRemoveHolding}
          />
          <FinanceEntries
            key={month}
            summary={data}
            defaultDate={defaultDate}
            initialKind={initialKind}
            onAdd={finance.addEntry}
            onUpdate={finance.updateEntry}
            onRemove={requestRemoveEntry}
            onRemoveMany={requestRemoveEntries}
          />
          <FinanceOwed
            owed={data.owed}
            held={data.heldByEmployer}
            payments={finance.owedPayments}
            currency={currency}
            onReceived={(item, changes) => finance.updateEntry(item.entryId, changes)}
            onPayment={(item, { requestId, ...payment }) => finance.addOwedPayment(item.entryId, payment, requestId)}
            onRemove={requestRemoveOwed}
            onUndoPayment={finance.undoOwedPayment}
          />
          <FinanceAnalytics refreshKey={finance.version} currency={currency} />
          <div id="finance-accounts" tabIndex={-1}>
            <FinanceAccounts
              accounts={data.accounts}
              currency={currency}
              onAdd={finance.addAccount}
              onUpdate={finance.updateAccount}
              onLogDifference={finance.addEntry}
              onRemove={requestRemoveAccount}
            />
          </div>
          <FinanceGoals
            goals={data.goals}
            plans={data.goalPlans}
            planSummary={data.goalPlanSummary}
            currency={currency}
            onAdd={finance.addGoal}
            onUpdate={(goal, changes) => finance.updateGoal(goal.id, changes)}
            onRemove={requestRemoveGoal}
          />
        </>
      )}
      <ConfirmActionDialog state={confirm} />
    </PageLayout>
  );
}
