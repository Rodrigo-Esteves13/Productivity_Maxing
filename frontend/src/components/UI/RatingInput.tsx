import ToggleChip from './ToggleChip';
import { RATING_MAX, RATING_MIN, RATING_VALUES } from '../../lib/rating';
import { useI18n } from '../../i18n/useI18n';

interface RatingInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
  // Explanatory text below (e.g. "1 = scattered, 5 = fully focused").
  hint?: string;
}

// 1 to 5 scale. Clicking the already chosen value leaves it blank again,
// because answering is always optional.
export default function RatingInput({ value, onChange, hint }: RatingInputProps) {
  const { t } = useI18n();
  return (
    <div>
      <div role="group" aria-label={t('ui.ratingFromTo', { min: RATING_MIN, max: RATING_MAX })} className="flex gap-1.5">
        {RATING_VALUES.map((level) => (
          <ToggleChip key={level} size="sm" pressed={value === level} onClick={() => onChange(value === level ? null : level)}>
            {level}
          </ToggleChip>
        ))}
      </div>
      {hint && <p className="mt-1 text-[11px] text-neutral-500">{hint}</p>}
    </div>
  );
}
