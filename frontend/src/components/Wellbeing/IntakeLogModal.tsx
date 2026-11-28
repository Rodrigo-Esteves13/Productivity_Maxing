import { useRef, useState, type FormEvent } from 'react';
import Modal from '../UI/Modal';
import Input from '../UI/Input';
import Button from '../UI/Button';
import ErrorState from '../UI/ErrorState';
import ToggleChip from '../UI/ToggleChip';
import { useI18n } from '../../i18n/useI18n';
import type { Medication, MedicationIntakeInput } from '../../types/models';

// Same as the backend limits (wellbeing.constants.ts).
const MAX_DOSE_LENGTH = 60;
const MAX_NOTE_LENGTH = 200;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;
// Length of AAAA-MM-DD in the datetime-local value.
const DATE_LENGTH = 10;

interface IntakeLogModalProps {
  medication: Medication | null;
  isSaving: boolean;
  // Day (AAAA-MM-DD) the intake list is already showing: the default date
  // follows it (e.g. yesterday), instead of always going back to today.
  defaultDayKey?: string | null;
  // keepOpen: saves and leaves the form open to record another intake.
  onSubmit: (input: MedicationIntakeInput, keepOpen: boolean) => Promise<boolean>;
  onClose: () => void;
}

// Value for <input type="datetime-local"> in the browser local time.
function localInputValue(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * MS_PER_MINUTE).toISOString().slice(0, 16);
}

// Current local time on the chosen day; without a day (or today) it is simply now.
function initialTakenAt(dayKey: string | null | undefined): string {
  const nowValue = localInputValue(new Date());
  return dayKey && dayKey < nowValue.slice(0, DATE_LENGTH) ? `${dayKey}${nowValue.slice(DATE_LENGTH)}` : nowValue;
}

function IntakeForm({
  medication,
  isSaving,
  defaultDayKey,
  onSubmit,
  onClose,
}: IntakeLogModalProps & { medication: Medication }) {
  const { t } = useI18n();
  const [takenAt, setTakenAt] = useState(() => initialTakenAt(defaultDayKey));
  const [loggedCount, setLoggedCount] = useState(0);
  // Prevents two taps in a row from saving the same intake twice.
  const busy = useRef(false);
  // Shortcuts: the date and time picker is annoying on mobile, and the
  // common case is "now" or "I forgot yesterday".
  const now = localInputValue(new Date());
  const yesterday = localInputValue(new Date(Date.now() - MS_PER_DAY));
  const [dose, setDose] = useState(medication.dosage ?? '');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');

  const submit = async (keepOpen: boolean) => {
    if (busy.current) return;
    const at = new Date(takenAt);
    if (Number.isNaN(at.getTime())) {
      setFormError(t('wellbeing.meds.intake.timeInvalid'));
      return;
    }
    setFormError('');
    busy.current = true;
    const ok = await onSubmit(
      {
        medicationId: medication.id,
        takenAt: at.toISOString(),
        dose: dose.trim() || undefined,
        note: note.trim() || undefined,
      },
      keepOpen,
    ).finally(() => {
      busy.current = false;
    });
    if (!ok) {
      setFormError(t('wellbeing.meds.intake.saveError'));
    } else if (keepOpen) {
      setLoggedCount((n) => n + 1);
      setNote('');
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <p className="rounded-md border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-300">
        {t('wellbeing.meds.generalCaution')}
      </p>
      <Input
        type="datetime-local"
        label={t('wellbeing.meds.intake.when')}
        value={takenAt}
        max={localInputValue(new Date())}
        onChange={(e) => setTakenAt(e.target.value)}
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('wellbeing.meds.intake.when')}>
        <ToggleChip size="sm" pressed={takenAt === now} onClick={() => setTakenAt(now)}>
          {t('wellbeing.meds.intake.now')}
        </ToggleChip>
        <ToggleChip size="sm" pressed={takenAt === yesterday} onClick={() => setTakenAt(yesterday)}>
          {t('wellbeing.meds.intake.yesterdaySameTime')}
        </ToggleChip>
      </div>
      <Input
        label={t('wellbeing.meds.dosage')}
        value={dose}
        maxLength={MAX_DOSE_LENGTH}
        placeholder={t('wellbeing.meds.dosagePlaceholder')}
        onChange={(e) => setDose(e.target.value)}
      />
      <Input
        label={t('wellbeing.meds.intake.note')}
        value={note}
        maxLength={MAX_NOTE_LENGTH}
        onChange={(e) => setNote(e.target.value)}
      />
      <p className="text-xs font-medium text-amber-300">{t('wellbeing.meds.alwaysAskDoctor')}</p>
      <p className="text-xs text-neutral-400">{t('wellbeing.meds.intake.onlyRecord')}</p>
      <p className="text-xs text-neutral-500">{t('wellbeing.meds.legal')}</p>
      {formError && <ErrorState message={formError} />}
      {loggedCount > 0 && (
        <p role="status" className="text-xs text-violet-300">
          {t('wellbeing.meds.intake.loggedCount', { count: loggedCount })}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={isSaving} onClick={() => void submit(true)}>
          {t('wellbeing.meds.intake.logAnother')}
        </Button>
        <Button type="submit" size="sm" disabled={isSaving}>
          {isSaving ? t('common.saving') : t('wellbeing.meds.intake.log')}
        </Button>
      </div>
    </form>
  );
}

// Record an "as needed" intake. Only saves the record: the app does not
// assess whether the intake is safe.
export default function IntakeLogModal(props: IntakeLogModalProps) {
  const { t } = useI18n();
  const { medication, onClose } = props;
  // Keeps the last medication so the content does not change during the
  // exit animation; openId changes on each opening so the form starts over.
  const [shown, setShown] = useState(medication);
  const [openId, setOpenId] = useState(0);
  if (medication && medication !== shown) {
    setShown(medication);
    setOpenId((n) => n + 1);
  }
  return (
    <Modal
      isOpen={medication !== null}
      onClose={onClose}
      title={t('wellbeing.meds.intake.titleMedication', { name: shown?.name ?? '' })}
    >
      {shown && <IntakeForm key={openId} {...props} medication={shown} />}
    </Modal>
  );
}
