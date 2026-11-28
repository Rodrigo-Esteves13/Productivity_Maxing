import { CheckIcon, XIcon } from '../UI/Icons';
import { useI18n } from '../../i18n/useI18n';

interface AttendanceToggleProps {
  subject: string;
  attended: boolean | null | undefined;
  onChange: (attended: boolean | null) => void;
}

const OPTIONS = [
  {
    value: true,
    labelKey: 'attendance.present',
    Icon: CheckIcon,
    activeClass: 'border-violet-500 bg-violet-600 text-white',
  },
  {
    value: false,
    labelKey: 'attendance.absent',
    Icon: XIcon,
    activeClass: 'border-red-700 bg-red-900/70 text-red-100',
  },
] as const;

// Two icon-only buttons (the 7 column grid has no width for
// text): attended / missed. Clicking the one already active clears the mark.
export default function AttendanceToggle({ subject, attended, onChange }: AttendanceToggleProps) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('attendance.groupLabel', { subject })} className="flex gap-1">
      {OPTIONS.map(({ value, labelKey, Icon, activeClass }) => {
        const pressed = attended === value;
        return (
          <button
            key={labelKey}
            type="button"
            aria-pressed={pressed}
            aria-label={t(labelKey)}
            title={t(labelKey)}
            onClick={() => onChange(pressed ? null : value)}
            className={`flex h-6 w-6 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
              pressed ? activeClass : 'border-neutral-700 text-neutral-500 hover:text-white'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
