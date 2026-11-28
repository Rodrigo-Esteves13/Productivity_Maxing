import { useState } from 'react';
import type { FormEvent } from 'react';
import { updateTask } from '../../../api/tasksService';
import { useI18n } from '../../../i18n/useI18n';

const MIN_HOURS = 0.25;
const MAX_HOURS = 15; // aligned with MAX_TASK_MINUTES (900) in the backend
const MINUTES_PER_HOUR = 60;

interface EstimateEditorProps {
  taskId: string;
  currentMinutes: number;
  onSaved: () => void;
  onCancel: () => void;
}

// Sets the manual estimate of the task (Task.estimatedMinutes) without leaving the
// plan: it is the most direct way to fix a guess that does not match
// reality, and it takes precedence over forecast and default values.
export default function EstimateEditor({ taskId, currentMinutes, onSaved, onCancel }: EstimateEditorProps) {
  const { t } = useI18n();
  const [hours, setHours] = useState(String(Math.round((currentMinutes / MINUTES_PER_HOUR) * 4) / 4));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(hours);
    if (!Number.isFinite(value) || value < MIN_HOURS || value > MAX_HOURS) {
      setError(t('ui.betweenHours', { min: MIN_HOURS, max: MAX_HOURS }));
      return;
    }

    try {
      setIsSaving(true);
      setError('');
      await updateTask(taskId, { estimatedMinutes: Math.round(value * MINUTES_PER_HOUR) });
      onSaved();
    } catch {
      setError(t('ui.couldNotSaveTheEstimate'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="mt-2 flex flex-wrap items-center gap-2">
      <label className="text-xs text-neutral-400" htmlFor={`estimate-${taskId}`}>
        {t('ui.hoursNeeded')}
      </label>
      <input
        id={`estimate-${taskId}`}
        type="number"
        step={0.25}
        min={MIN_HOURS}
        max={MAX_HOURS}
        value={hours}
        autoFocus
        onChange={(e) => setHours(e.target.value)}
        className="w-20 bg-neutral-900 border border-neutral-700 rounded-md px-2 py-1 text-sm text-neutral-100"
      />
      <button
        type="submit"
        disabled={isSaving}
        className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 px-2.5 py-1 text-xs rounded-md bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
      >
        {isSaving ? t('common.saving') : t('ui.save')}
      </button>
      <button type="button" onClick={onCancel} className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-xs text-neutral-400 hover:text-white">
        {t('ui.cancel')}
      </button>
      {error && <span role="alert" className="text-xs text-red-400">{error}</span>}
    </form>
  );
}
