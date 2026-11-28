import { useState, type FormEvent } from 'react';
import Card from '../UI/Card';
import Input from '../UI/Input';
import IconButton from '../UI/IconButton';
import ConfirmDialog from '../UI/ConfirmDialog';
import { TrashIcon, UndoIcon } from '../UI/Icons';
import FinanceSubmitButton from './FinanceSubmitButton';
import Money, { PrivateText } from './Money';
import type { FinanceHeldByEmployer, FinanceOwed as OwedData, FinanceOwedItem, FinanceOwedPaymentRow } from '../../api/financeService';
import { formatPercent, parseMoneyInput } from '../../lib/money';
import { toLocalDateKey } from '../../lib/dateKey';
import { useIdempotentSubmit } from '../../hooks/useIdempotentSubmit';
import { useMoneyText } from '../../hooks/usePrivacyMode';
import { undoErrorKey } from '../../lib/financeUndo';
import { useI18n } from '../../i18n/useI18n';

export interface ReceivedChanges {
  receivedAt: string;
  amountCents?: number;
}

const dayLabel = (day: string, lang: string) => new Date(`${day}T00:00:00`).toLocaleDateString(lang);

export interface OwedPaymentChanges {
  paidAt: string;
  amountCents: number;
  /** Idempotency-Key of this attempt (a retry does not pay twice). */
  requestId?: string;
}

interface ReceivedFormProps {
  item: FinanceOwedItem;
  onSubmit: (changes: ReceivedChanges, requestId: string) => Promise<boolean>;
  onCancel: () => void;
  // Partial payment: the amount is required and the debt stays open.
  partial?: boolean;
}

// "Mark as received": day (not before the loan) and optional received amount.
function ReceivedForm({ item, onSubmit, onCancel, partial = false }: ReceivedFormProps) {
  const { t } = useI18n();
  const { submit, isSubmitting } = useIdempotentSubmit();
  const [day, setDay] = useState(toLocalDateKey(new Date()));
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = amount.trim() ? parseMoneyInput(amount) : null;
    if (!day || day < item.since || (partial || amount.trim() ? cents === null || cents <= 0 : false)) {
      setError(t('finance.owed.invalidReceived'));
      return;
    }
    // Partial payment only up to the principal; the amount with interest goes through "Mark as received".
    if (partial && cents !== null && cents > item.principalCents) {
      setError(t('financeFixes.owed.paymentAbovePrincipal'));
      return;
    }
    setError('');
    const changes: ReceivedChanges = { receivedAt: day, ...(cents !== null && { amountCents: cents }) };
    if (await submit((key) => onSubmit(changes, key))) onCancel();
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Input label={t('finance.owed.receivedOn')} type="date" min={item.since} value={day} onChange={(e) => setDay(e.target.value)} />
      <Input label={t(partial ? 'finance.owed.paymentAmount' : 'finance.owed.receivedAmount')} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <FinanceSubmitButton isSubmitting={isSubmitting}>{t(partial ? 'finance.owed.confirmPayment' : 'finance.owed.confirmReceived')}</FinanceSubmitButton>
        <button type="button" onClick={onCancel} className="px-3 py-2 text-sm text-neutral-400 hover:text-white pointer-coarse:min-h-11">
          {t('common.cancel')}
        </button>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>
    </form>
  );
}

interface OwedRowProps {
  item: FinanceOwedItem;
  currency: string;
  onReceived: (item: FinanceOwedItem, changes: ReceivedChanges) => Promise<boolean>;
  onPayment: (item: FinanceOwedItem, payment: OwedPaymentChanges) => Promise<boolean>;
  onRemove: (item: FinanceOwedItem) => void;
}

function OwedRow({ item, currency, onReceived, onPayment, onRemove }: OwedRowProps) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<'received' | 'payment' | null>(null);
  const hasInterest = item.interestKind !== 'NONE' && item.interestRatePct !== null;
  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-neutral-100">
            <span className="truncate" title={item.debtorName ?? item.note ?? t('finance.owed.someone')}>{item.debtorName ?? item.note ?? t('finance.owed.someone')}</span>
            {item.overdue && (
              <span className="rounded-full border border-red-800 bg-red-900/50 px-2 py-0.5 text-[11px] font-semibold text-red-400">
                {t('finance.owed.overdueDays', { count: item.daysLate })}
              </span>
            )}
          </p>
          <p className="text-xs text-neutral-500">
            {t('finance.owed.since', { date: dayLabel(item.since, lang) })}
            {item.expectedDate && ` · ${t('finance.owed.dueOn', { date: dayLabel(item.expectedDate, lang) })}`}
            {hasInterest && ` · ${t(`finance.owed.interest.${item.interestKind}`)} ${formatPercent(item.interestRatePct ?? 0, lang)}`}
          </p>
        </div>
        <IconButton label={t('finance.owed.delete')} tone="danger" onClick={() => onRemove(item)}>
          <TrashIcon className="h-4 w-4" />
        </IconButton>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-neutral-500">{t('finance.owed.principal')}</dt>
          <dd className="tabular-nums text-neutral-200"><Money cents={item.principalCents} currency={currency} /></dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('finance.owed.interestToDate')}</dt>
          <dd className="tabular-nums text-neutral-200"><Money cents={item.interestToDateCents} currency={currency} prefix="+" /></dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('finance.owed.valueToday')}</dt>
          <dd className="tabular-nums text-neutral-100"><Money cents={item.valueTodayCents} currency={currency} /></dd>
        </div>
        <div>
          <dt className="text-neutral-500">{t('finance.owed.riskWeighted', { percent: formatPercent(item.latePaymentRiskPct, lang) })}</dt>
          <dd className="tabular-nums text-neutral-100"><Money cents={item.expectedValueCents} currency={currency} /></dd>
        </div>
      </dl>
      {item.lateScenario && (
        <p className="mt-1 text-xs text-neutral-500">
          <PrivateText
            render={(money) =>
              t('finance.owed.lateScenario', { date: dayLabel(item.lateScenario?.date ?? item.since, lang), amount: money(item.lateScenario?.valueCents ?? 0, currency) })
            }
          />
        </p>
      )}
      {item.payments.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-neutral-500">
          {item.payments.map((p) => (
            <li key={p.id}>
              {dayLabel(p.paidAt, lang)}: <Money cents={p.amountCents} currency={currency} />
            </li>
          ))}
        </ul>
      )}
      {mode ? (
        <ReceivedForm
          item={item}
          partial={mode === 'payment'}
          onSubmit={(changes, requestId) =>
            mode === 'payment'
              ? onPayment(item, { paidAt: changes.receivedAt, amountCents: changes.amountCents ?? 0, requestId })
              : onReceived(item, changes)
          }
          onCancel={() => setMode(null)}
        />
      ) : (
        <div className="mt-2 flex flex-wrap gap-4">
          <button type="button" onClick={() => setMode('payment')} className="text-sm text-violet-400 hover:text-violet-300 pointer-coarse:min-h-11">
            {t('finance.owed.addPayment')}
          </button>
          <button type="button" onClick={() => setMode('received')} className="text-sm text-violet-400 hover:text-violet-300 pointer-coarse:min-h-11">
            {t('finance.owed.markReceived')}
          </button>
        </div>
      )}
    </li>
  );
}

interface FinanceOwedProps {
  owed: OwedData;
  held: FinanceHeldByEmployer;
  payments: FinanceOwedPaymentRow[];
  currency: string;
  onReceived: OwedRowProps['onReceived'];
  onPayment: OwedRowProps['onPayment'];
  onRemove: OwedRowProps['onRemove'];
  /** Undoes a partial payment; rejects with the API error so the dialog can show it. */
  onUndoPayment: (paymentId: string) => Promise<void>;
}

// Undo a payment from the history: confirmation, "undoing" state and
// error inside the dialog itself (stays open until it succeeds or is cancelled).
function useUndoPayment(onUndoPayment: FinanceOwedProps['onUndoPayment']) {
  const { t } = useI18n();
  const [target, setTarget] = useState<FinanceOwedPaymentRow | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    target,
    isBusy,
    error,
    open: (payment: FinanceOwedPaymentRow) => {
      setError(null);
      setTarget(payment);
    },
    cancel: () => setTarget(null),
    confirm: async () => {
      if (!target) return;
      setIsBusy(true);
      setError(null);
      try {
        await onUndoPayment(target.id);
        setTarget(null);
      } catch (err) {
        setError(t(undoErrorKey(err)));
      } finally {
        setIsBusy(false);
      }
    },
  };
}

// Money owed to me (outside the balance until received) and money held
// by the employer (informational only).
export default function FinanceOwed({ owed, held, payments, currency, onReceived, onPayment, onRemove, onUndoPayment }: FinanceOwedProps) {
  const { t, lang } = useI18n();
  const moneyText = useMoneyText();
  const undo = useUndoPayment(onUndoPayment);
  return (
    <>
      <Card className="mb-6">
        <h3 className="mb-1 text-sm font-semibold text-neutral-200">{t('finance.owed.panelTitle')}</h3>
        <p className="mb-3 text-xs text-neutral-500">{t('finance.owed.panelHelp')}</p>
        {owed.items.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('finance.owed.empty')}</p>
        ) : (
          <>
            <dl className="mb-2 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg bg-neutral-800/50 p-2">
                <dt className="text-xs text-neutral-400">{t('finance.owed.totalOwed')}</dt>
                <dd className="text-base font-semibold tabular-nums text-white"><Money cents={owed.totalOwedCents} currency={currency} /></dd>
              </div>
              <div className="rounded-lg bg-neutral-800/50 p-2">
                <dt className="text-xs text-neutral-400">{t('finance.owed.totalRisk')}</dt>
                <dd className="text-base font-semibold tabular-nums text-white"><Money cents={owed.totalRiskWeightedCents} currency={currency} /></dd>
              </div>
              <div className="rounded-lg bg-neutral-800/50 p-2">
                <dt className="text-xs text-neutral-400">{t('finance.owed.overdueCount')}</dt>
                <dd className="text-base font-semibold tabular-nums text-white">{owed.overdueCount}</dd>
              </div>
            </dl>
            <ul className="divide-y divide-neutral-800">
              {owed.items.map((item) => (
                <OwedRow key={item.entryId} item={item} currency={currency} onReceived={onReceived} onPayment={onPayment} onRemove={onRemove} />
              ))}
            </ul>
          </>
        )}
      </Card>
      <Card className="mb-6">
        <details>
          <summary className="cursor-pointer pointer-coarse:py-3 text-sm font-semibold text-neutral-200">{t('finance.owed.history.title')}</summary>
          {payments.length === 0 ? (
            <p className="mt-3 text-sm text-neutral-500">{t('finance.owed.history.empty')}</p>
          ) : (
            <ul className="mt-3 divide-y divide-neutral-800 text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="text-neutral-300">
                    {p.debtorName ?? t('finance.owed.history.unknown')}
                    <span className="text-neutral-500"> · {dayLabel(p.paidAt, lang)}</span>
                  </span>
                  <span className="flex items-center gap-1 tabular-nums text-neutral-200">
                    <Money cents={p.amountCents} currency={currency} />
                    <IconButton
                      label={t('financeUndo.button')}
                      tone="danger"
                      disabled={undo.isBusy}
                      onClick={() => undo.open(p)}
                    >
                      <UndoIcon className="h-4 w-4" />
                    </IconButton>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </details>
      </Card>
      {held.items.length > 0 && (
        <Card className="mb-6">
          <h3 className="mb-1 text-sm font-semibold text-neutral-200">{t('finance.held.title')}</h3>
          <p className="mb-3 text-xs text-neutral-500">{t('finance.held.help')}</p>
          <p className="mb-2 text-lg font-semibold tabular-nums text-white"><Money cents={held.totalCents} currency={currency} /></p>
          <ul className="space-y-1 text-sm">
            {held.items.map((h) => (
              <li key={h.entryId} className="flex flex-wrap justify-between gap-2">
                <span className="text-neutral-300">
                  {h.note ?? t('finance.held.fallbackName')}
                  <span className="text-neutral-500"> · {t('finance.held.since', { date: dayLabel(h.since, lang) })}</span>
                </span>
                <span className="tabular-nums text-neutral-200">
                  <Money cents={h.withheldCents} currency={currency} />
                  <span className="ml-2 text-xs text-neutral-500">
                    {h.releaseDate ? t('finance.held.release', { date: dayLabel(h.releaseDate, lang) }) : t('finance.held.noRelease')}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {undo.target && (
        <ConfirmDialog
          title={t('financeUndo.confirmTitle')}
          message={t('financeUndo.confirmMessage', {
            amount: moneyText(undo.target.amountCents, currency),
            name: undo.target.debtorName ?? t('finance.owed.history.unknown'),
            date: dayLabel(undo.target.paidAt, lang),
          })}
          confirmLabel={undo.isBusy ? t('financeUndo.undoing') : t('financeUndo.confirm')}
          cancelLabel={t('common.cancel')}
          tone="danger"
          isBusy={undo.isBusy}
          error={undo.error}
          onConfirm={() => void undo.confirm()}
          onCancel={undo.cancel}
        />
      )}
    </>
  );
}
