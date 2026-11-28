import { useState } from 'react';
import Button from '../../UI/Button';
import FormField from '../../UI/FormField';
import Input from '../../UI/Input';
import RatingInput from '../../UI/RatingInput';
import { useI18n } from '../../../i18n/useI18n';
import { fillNodes } from '../../../i18n/fillNodes';

export interface StopDetails {
  note?: string;
  focusRating?: number;
  markTaskDone: boolean;
}

interface StopSessionPanelProps {
  // Title of the linked task, if any (only then does "mark as done" make sense).
  taskTitle: string | null;
  isSubmitting: boolean;
  onConfirm: (details: StopDetails) => void;
  onCancel: () => void;
}

// On stop: note, concentration (1 to 5) and, if there is a task, "I am done". All
// optional: you can save without answering anything.
export default function StopSessionPanel({ taskTitle, isSubmitting, onConfirm, onCancel }: StopSessionPanelProps) {
  const { t } = useI18n();
  const [note, setNote] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [markDone, setMarkDone] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <FormField label={t('ui.noteOptional')} htmlFor="stop-note">
        <Input
          id="stop-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('ui.whatDidYouStudy')}
          maxLength={500}
        />
      </FormField>

      <div>
        <p className="mb-1.5 text-sm font-medium text-neutral-300">{t('ui.howFocusedWereYouOptional')}</p>
        <RatingInput value={rating} onChange={setRating} hint={t('ui.1Scattered5FullyFocused')} />
      </div>

      {taskTitle && (
        <label className="flex items-start gap-2 text-sm text-neutral-300">
          <input
            type="checkbox"
            checked={markDone}
            onChange={(e) => setMarkDone(e.target.checked)}
            className="mt-0.5 accent-violet-500"
          />
          <span>
            {fillNodes(t('ui.iFinishedTask'), { task: <span className="text-white">{taskTitle}</span> })}
          </span>
        </label>
      )}

      <div className="flex gap-2">
        <Button
          variant="primary"
          className="flex-1"
          disabled={isSubmitting}
          onClick={() =>
            onConfirm({
              note: note.trim() || undefined,
              focusRating: rating ?? undefined,
              markTaskDone: markDone,
            })
          }
        >
          {isSubmitting ? t('common.saving') : t('ui.saveSession')}
        </Button>
        <Button variant="secondary" disabled={isSubmitting} onClick={onCancel}>
          {t('ui.keepGoing')}
        </Button>
      </div>
    </div>
  );
}
