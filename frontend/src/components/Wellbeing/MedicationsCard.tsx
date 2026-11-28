import { useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardCard, { CardHeading } from '../UI/DashboardCard';
import EmptyState from '../UI/EmptyState';
import ErrorState from '../UI/ErrorState';
import IconButton from '../UI/IconButton';
import LinesSkeleton from '../UI/LinesSkeleton';
import Button from '../UI/Button';
import { BellIcon, ChevronLeftIcon, ChevronRightIcon, PencilIcon, PlusIcon, TrashIcon } from '../UI/Icons';
import MedicationForm from './MedicationForm';
import IntakeLogModal from './IntakeLogModal';
import IntakeEditModal from './IntakeEditModal';
import MedicationDisclaimerGate, { DisclaimerText } from './MedicationDisclaimer';
import SupportLinesPanel from './SupportLinesPanel';
import MedicationPushWarning from './MedicationPushWarning';
import { formatClock, formatDateTime } from '../../lib/timeFormat';
import { useMedicationReminderStatus } from '../../hooks/useMedicationReminderStatus';
import { APP_TIME_ZONE } from '../../lib/dateKey';
import { useFeedback } from '../../context/useFeedback';
import { useI18n } from '../../i18n/useI18n';
import { useUndoableDelete } from '../../hooks/useUndoableDelete';
import { MAX_DOSE_PAST_DAYS, type useMedications } from '../../hooks/useMedications';
import type { Medication, MedicationDaySlot, MedicationIntake, MedicationReminderSlotStatus } from '../../types/models';

interface MedicationsCardProps {
  meds: ReturnType<typeof useMedications>;
}

function DoseRow({ slot, onToggle }: { slot: MedicationDaySlot; onToggle: () => void }) {
  return (
    <li>
      <label className="flex cursor-pointer items-center gap-3 rounded-md bg-neutral-800/50 px-3 py-3">
        <input type="checkbox" className="h-6 w-6 shrink-0 accent-violet-500" checked={slot.taken} onChange={onToggle} />
        <span className="font-mono text-sm tabular-nums text-neutral-400">{formatClock(slot.slotMinutes)}</span>
        <span
          title={slot.dosage ? `${slot.name} · ${slot.dosage}` : slot.name}
          className={`min-w-0 flex-1 truncate text-sm ${slot.taken ? 'text-neutral-500 line-through' : 'text-neutral-100'}`}
        >
          {slot.name}
          {slot.dosage && <span className="text-neutral-500"> · {slot.dosage}</span>}
        </span>
      </label>
    </li>
  );
}

function IntakeRow({
  intake,
  onEdit,
  onDelete,
}: {
  intake: MedicationIntake;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t, lang } = useI18n();
  const dateTime = formatDateTime(intake.takenAt, lang);
  const detail = intake.note ? `${dateTime} · ${intake.note}` : dateTime;
  const title = intake.dose ? `${intake.name} · ${intake.dose}` : intake.name;
  return (
    <li className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 hover:bg-neutral-800/40">
      <div className="min-w-0">
        <p className="truncate text-sm text-neutral-100" title={title}>
          {intake.name}
          {intake.dose && <span className="text-neutral-500"> · {intake.dose}</span>}
        </p>
        <p className="truncate text-xs tabular-nums text-neutral-500" title={detail}>
          {detail}
        </p>
      </div>
      <div className="flex shrink-0 items-center">
        <IconButton label={t('ux4well.intake.edit')} onClick={onEdit}>
          <PencilIcon className="h-4 w-4" />
        </IconButton>
        <IconButton label={t('wellbeing.meds.intake.delete')} tone="danger" onClick={onDelete}>
          <TrashIcon className="h-4 w-4" />
        </IconButton>
      </div>
    </li>
  );
}

// One line per intake: what happened to today's reminder. Neutral, amber
// only when the reminder failed.
function ReminderStatusLine({ slot }: { slot: MedicationReminderSlotStatus }) {
  const { t, lang } = useI18n();
  const clock = formatClock(slot.slotMinutes);
  const timeOf = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleTimeString(lang, {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: APP_TIME_ZONE,
        })
      : '';
  const sentAt = timeOf(slot.remindedAt);
  // Second reminder: only matters while the intake is still not taken.
  const followUp =
    slot.state === 'reminded' && slot.followUpRemindedAt
      ? ` · ${t('medFollowUp.sent', { time: timeOf(slot.followUpRemindedAt) })}`
      : '';
  if (slot.state === 'missed') {
    return (
      <p className="text-xs text-amber-300">
        {clock} · {t('medReminderStatus.missed')}{' '}
        <Link to="/profile" className="underline hover:text-amber-200">
          {t('medReminderStatus.missedHint')}
        </Link>
      </p>
    );
  }
  return (
    <p className="text-xs text-neutral-500">
      {clock} · {t(`medReminderStatus.${slot.state}`, { time: sentAt, clock })}
      {followUp}
    </p>
  );
}

// Detail line of a medication in the management list.
function scheduleSummary(m: Medication, t: ReturnType<typeof useI18n>['t']): string {
  const when = m.schedule === 'AS_NEEDED' ? t('wellbeing.meds.schedule.AS_NEEDED') : m.times.map(formatClock).join(', ');
  const parts = [when];
  if (!m.active) parts.push(t('wellbeing.meds.paused'));
  return parts.join(' · ');
}

// Medication: reminders and intake records. On purpose it does not assess
// doses, combinations or dependence: it only reminds, records and says to
// talk to the doctor.
export default function MedicationsCard({ meds }: MedicationsCardProps) {
  const { t, lang } = useI18n();
  const { notify, confirm } = useFeedback();
  const offerUndoDelete = useUndoableDelete();
  // Independent forms: opening the edit of a medication does not close
  // another one's, nor the "Adicionar" one (U-B14).
  const [adding, setAdding] = useState(false);
  const [editingIds, setEditingIds] = useState<string[]>([]);
  const [logging, setLogging] = useState<Medication | null>(null);
  const [editingIntake, setEditingIntake] = useState<MedicationIntake | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const openEdit = (id: string) => setEditingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  const closeEdit = (id: string) => setEditingIds((prev) => prev.filter((x) => x !== id));

  const reportFailure = (ok: boolean) => {
    if (!ok) notify(t('wellbeing.meds.saveError'), 'error');
  };

  const handleDelete = async (medication: Medication) => {
    const ok = await confirm({
      title: t('wellbeing.meds.deleteTitle'),
      message: t('wellbeing.meds.deleteMessage', { name: medication.name }),
      confirmLabel: t('wellbeing.meds.delete'),
      tone: 'danger',
    });
    if (ok) reportFailure(await meds.remove(medication.id));
  };

  const handleDeleteIntake = async (intake: MedicationIntake) => {
    const ok = await confirm({
      title: t('wellbeing.meds.intake.deleteTitle'),
      message: t('wellbeing.meds.intake.deleteMessage'),
      confirmLabel: t('wellbeing.meds.intake.delete'),
      tone: 'danger',
    });
    if (!ok) return;
    const removed = await meds.removeIntake(intake.id);
    reportFailure(removed);
    if (!removed) return;
    offerUndoDelete({
      message: t('f7money.intakeDeleted', { name: intake.name }),
      restore: async () => {
        if (!(await meds.restoreIntake(intake))) throw new Error('intake restore failed');
      },
    });
  };

  const handleToggleActive = async (medication: Medication) => {
    setTogglingId(medication.id);
    const ok = await meds.update(medication.id, { active: !medication.active });
    setTogglingId(null);
    if (!ok) {
      notify(t('wellbeing.meds.saveError'), 'error');
      return;
    }
    notify(t(medication.active ? 'ux4well.meds.pausedToast' : 'ux4well.meds.resumedToast', { name: medication.name }), 'success');
  };

  const hasDaily = meds.medications.some((m) => m.active && m.schedule === 'DAILY');
  const hasReminders = meds.medications.some((m) => m.active && m.schedule === 'DAILY' && m.remindersEnabled);
  const accepted = meds.disclaimer?.accepted ?? false;
  const reminderStatus = useMedicationReminderStatus(accepted && hasReminders, meds.version);
  // Any active medication accepts a one-off intake (extra dose, or two in a
  // row), not only the "as needed" ones.
  const loggable = meds.medications.filter((m) => m.active);

  return (
    <DashboardCard>
      <div className="mb-1 flex items-center justify-between gap-2">
        <CardHeading>{t('wellbeing.meds.title')}</CardHeading>
        {accepted && !adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex min-h-8 items-center gap-1 text-xs font-medium text-violet-400 hover:text-violet-300 pointer-coarse:min-h-11"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            {t('wellbeing.meds.add')}
          </button>
        )}
      </div>
      <p className="mb-2 text-sm font-medium text-amber-300">{t('wellbeing.meds.alwaysAskDoctor')}</p>
      <p className="mb-4 text-xs text-neutral-500">{t('wellbeing.meds.legal')}</p>

      {meds.disclaimer && !accepted && (
        <MedicationDisclaimerGate
          version={meds.disclaimer.version}
          isSaving={meds.isSaving}
          onAccept={meds.acceptDisclaimer}
        />
      )}

      {accepted && <MedicationPushWarning hasReminders={hasReminders} />}

      {accepted && adding && (
        <div className="mb-4">
          <MedicationForm
            isSaving={meds.isSaving}
            submitLabel={t('wellbeing.meds.add')}
            onSubmit={async (input) => {
              const ok = await meds.add(input);
              if (ok) setAdding(false);
              return ok;
            }}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}

      {meds.isLoading ? (
        <LinesSkeleton lines={3} />
      ) : meds.error ? (
        <ErrorState message={t('wellbeing.meds.loadError')} onRetry={() => void meds.reload()} />
      ) : !accepted ? null : meds.medications.length === 0 ? (
        !adding && <EmptyState variant="inline" message={t('wellbeing.meds.empty')} />
      ) : (
        <>
          {meds.refreshFailed && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-300"
            >
              <span>{t('ux4well.meds.refreshFailed')}</span>
              <button
                type="button"
                onClick={() => void meds.reload()}
                className="font-medium underline hover:text-amber-200 pointer-coarse:min-h-11"
              >
                {t('common.tryAgain')}
              </button>
            </div>
          )}
          {hasDaily && (
            <>
              {/* Arrows to go to a past day and mark the forgotten intake. */}
              <div className="mb-2 flex items-center gap-1">
                <IconButton
                  label={t('wellbeing.meds.prevDay')}
                  disabled={meds.dayOffset >= MAX_DOSE_PAST_DAYS}
                  onClick={() => meds.setDayOffset(meds.dayOffset + 1)}
                >
                  <ChevronLeftIcon className="h-4 w-4" />
                </IconButton>
                <h3 className="min-w-[6rem] text-center text-sm font-medium text-neutral-200" aria-live="polite">
                  {meds.dayOffset === 0
                    ? t('wellbeing.meds.today')
                    : meds.dayOffset === 1
                      ? t('wellbeing.meds.yesterday')
                      : new Date(`${meds.dayKey}T12:00:00Z`).toLocaleDateString(lang, {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })}
                </h3>
                <IconButton
                  label={t('wellbeing.meds.nextDay')}
                  disabled={meds.dayOffset === 0}
                  onClick={() => meds.setDayOffset(meds.dayOffset - 1)}
                >
                  <ChevronRightIcon className="h-4 w-4" />
                </IconButton>
                {meds.dayOffset > 0 && (
                  <button
                    type="button"
                    onClick={() => meds.setDayOffset(0)}
                    className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 ml-auto text-xs font-medium text-violet-400 hover:text-violet-300"
                  >
                    {t('wellbeing.meds.backToToday')}
                  </button>
                )}
              </div>
              {meds.dayOffset > 0 && (
                <p className="mb-2 text-xs text-neutral-400">{t('wellbeing.meds.pastDayHint')}</p>
              )}
              {meds.slots.length === 0 ? (
                <EmptyState
                  variant="inline"
                  message={t(meds.dayOffset === 0 ? 'wellbeing.meds.nothingToday' : 'wellbeing.meds.nothingThisDay')}
                />
              ) : (
                <ul className="mb-5 space-y-1.5">
                  {meds.slots.map((slot) => (
                    <DoseRow
                      key={`${slot.medicationId}:${slot.slotMinutes}`}
                      slot={slot}
                      onToggle={() => void meds.toggleDose(slot).then(reportFailure)}
                    />
                  ))}
                </ul>
              )}
            </>
          )}

          {(loggable.length > 0 || meds.intakes.length > 0) && (
            <>
              <h3 className="mb-2 text-sm font-medium text-neutral-200">{t('wellbeing.meds.intake.heading')}</h3>
              <div className="mb-3 flex flex-wrap gap-2">
                {loggable.map((m) => (
                  <Button key={m.id} variant="secondary" size="sm" onClick={() => setLogging(m)}>
                    {t('wellbeing.meds.intake.logButton', { name: m.name })}
                  </Button>
                ))}
              </div>
              {meds.intakes.length === 0 ? (
                <EmptyState variant="inline" message={t('wellbeing.meds.intake.empty')} />
              ) : (
                <ul className="mb-5 space-y-1">
                  {meds.intakes.map((intake) => (
                    <IntakeRow
                      key={intake.id}
                      intake={intake}
                      onEdit={() => setEditingIntake(intake)}
                      onDelete={() => void handleDeleteIntake(intake)}
                    />
                  ))}
                </ul>
              )}
              {meds.canShowMoreIntakes && (
                <button
                  type="button"
                  disabled={meds.isSaving}
                  onClick={meds.showMoreIntakes}
                  className="-mt-3 mb-5 min-h-8 text-xs font-medium text-violet-400 hover:text-violet-300 disabled:opacity-50 pointer-coarse:min-h-11"
                >
                  {t('ux4well.intake.showMore', { days: meds.intakeDays })}
                </button>
              )}
            </>
          )}

          <h3 className="mb-2 mt-5 text-sm font-medium text-neutral-200">{t('wellbeing.meds.manage')}</h3>
          <ul className="space-y-1.5">
            {meds.medications.map((m) =>
              editingIds.includes(m.id) ? (
                <li key={m.id}>
                  <MedicationForm
                    initial={m}
                    isSaving={meds.isSaving}
                    submitLabel={t('common.save')}
                    onSubmit={async (input) => {
                      const ok = await meds.update(m.id, input);
                      if (ok) closeEdit(m.id);
                      return ok;
                    }}
                    onCancel={() => closeEdit(m.id)}
                  />
                </li>
              ) : (
                <li key={m.id} className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 hover:bg-neutral-800/40">
                  <div className="min-w-0">
                    <p
                      className={`truncate text-sm ${m.active ? 'text-neutral-100' : 'text-neutral-500'}`}
                      title={m.dosage ? `${m.name} · ${m.dosage}` : m.name}
                    >
                      {m.name}
                      {m.dosage && <span className="text-neutral-500"> · {m.dosage}</span>}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-neutral-500">
                      {m.remindersEnabled && m.schedule === 'DAILY' && (
                        <BellIcon className="h-3 w-3 shrink-0" aria-label={t('wellbeing.meds.reminders')} />
                      )}
                      <span className="truncate" title={scheduleSummary(m, t)}>
                        {scheduleSummary(m, t)}
                      </span>
                    </p>
                    {m.active && m.remindersEnabled && m.schedule === 'DAILY' && (
                      <div className="mt-0.5 space-y-0.5">
                        {reminderStatus.slotsFor(m.id).map((slot) => (
                          <ReminderStatusLine key={slot.slotMinutes} slot={slot} />
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={togglingId !== null}
                      aria-busy={togglingId === m.id}
                      onClick={() => void handleToggleActive(m)}
                    >
                      {togglingId === m.id
                        ? t('common.saving')
                        : m.active
                          ? t('wellbeing.meds.pause')
                          : t('wellbeing.meds.resume')}
                    </Button>
                    <IconButton label={t('wellbeing.meds.edit')} onClick={() => openEdit(m.id)}>
                      <PencilIcon className="h-4 w-4" />
                    </IconButton>
                    <IconButton label={t('wellbeing.meds.delete')} tone="danger" onClick={() => void handleDelete(m)}>
                      <TrashIcon className="h-4 w-4" />
                    </IconButton>
                  </div>
                </li>
              ),
            )}
          </ul>
        </>
      )}

      {/* Emergency and support numbers always visible, even before accepting. */}
      <div className="mt-5">
        <SupportLinesPanel />
      </div>

      {accepted && (
        <details className="mt-5 text-xs text-neutral-500">
          <summary className="cursor-pointer select-none pointer-coarse:py-3 hover:text-neutral-300">
            {t('wellbeing.meds.disclaimer.reread')}
          </summary>
          <div className="mt-2">
            <DisclaimerText />
          </div>
        </details>
      )}

      <IntakeEditModal
        intake={editingIntake}
        isSaving={meds.isSaving}
        onSubmit={async (id, changes) => {
          const ok = await meds.editIntake(id, changes);
          if (ok) {
            setEditingIntake(null);
            notify(t('ux4well.intake.edited'), 'success');
          }
          return ok;
        }}
        onClose={() => setEditingIntake(null)}
      />

      <IntakeLogModal
        medication={logging}
        isSaving={meds.isSaving}
        defaultDayKey={meds.dayOffset > 0 ? meds.dayKey : null}
        onSubmit={async (input, keepOpen) => {
          const ok = await meds.logIntake(input);
          if (ok && !keepOpen) setLogging(null);
          return ok;
        }}
        onClose={() => setLogging(null)}
      />
    </DashboardCard>
  );
}
