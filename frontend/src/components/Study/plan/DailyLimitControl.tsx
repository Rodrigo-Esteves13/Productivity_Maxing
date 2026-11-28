import { useState } from 'react';
import { formatDuration } from '../../../lib/timeFormat';
import { useI18n } from '../../../i18n/useI18n';

const STEP_MINUTES = 30;
const MIN_MINUTES = 30;
const MAX_MINUTES = 720;

interface DailyLimitControlProps {
  value: number;
  onCommit: (minutes: number) => void;
}

// Safeguard in 30 minute steps. Only saves when the user releases the
// control, so as not to fire a request (and a plan recalculation) on
// every slider step.
export default function DailyLimitControl({ value, onCommit }: DailyLimitControlProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(value);

  return (
    <div className="mb-4">
      <label
        htmlFor="daily-study-limit"
        className="flex items-center justify-between text-xs text-neutral-400 mb-1"
      >
        <span>{t('ui.dailyStudyLimit')}</span>
        <span className="text-neutral-200 font-medium">{formatDuration(draft)}</span>
      </label>
      <input
        id="daily-study-limit"
        type="range"
        min={MIN_MINUTES}
        max={MAX_MINUTES}
        step={STEP_MINUTES}
        value={draft}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={() => draft !== value && onCommit(draft)}
        onKeyUp={() => draft !== value && onCommit(draft)}
        className="w-full accent-violet-500 pointer-coarse:min-h-11"
      />
    </div>
  );
}
