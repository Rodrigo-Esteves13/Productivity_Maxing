import FormField from '../../UI/FormField';
import Input from '../../UI/Input';
import Select from '../../UI/Select';
import { useEnumLabel } from '../../../hooks/useEnumLabel';
import { useI18n } from '../../../i18n/useI18n';
import { DATE_CERTAINTIES, EFFORTS } from '../../../lib/taskReadiness';

interface ReadinessFieldsProps {
  idPrefix: string;
  effort: string;
  dateCertainty: string;
  isBlocked: boolean;
  availableFrom: string;
  blockedByTaskId: string;
  blockerOptions: { id: string; title: string }[];
  onBlockedByChange: (value: string) => void;
  onEffortChange: (value: string) => void;
  onDateCertaintyChange: (value: string) => void;
  onIsBlockedChange: (value: boolean) => void;
  onAvailableFromChange: (value: string) => void;
}

// Three things that difficulty and date alone do not say: how much work
// the task takes (easy but exhausting), whether the date is really set,
// and whether it can already be started. All three affect the study plan
// and the delays (see Effort/DateCertainty/isBlocked in schema.prisma).
export default function ReadinessFields({
  idPrefix,
  effort,
  dateCertainty,
  isBlocked,
  availableFrom,
  blockedByTaskId,
  blockerOptions,
  onBlockedByChange,
  onEffortChange,
  onDateCertaintyChange,
  onIsBlockedChange,
  onAvailableFromChange,
}: ReadinessFieldsProps) {
  const { t } = useI18n();
  const enumLabel = useEnumLabel();
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FormField label={t('readiness.effort')} htmlFor={`${idPrefix}-effort`}>
          <Select
            id={`${idPrefix}-effort`}
            value={effort}
            onChange={(e) => onEffortChange(e.target.value)}
            className="w-full"
          >
            <option value="">{t('readiness.effortNotSet')}</option>
            {EFFORTS.map((value) => (
              <option key={value} value={value}>
                {enumLabel(value)}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-neutral-500">{t('readiness.effortHelp')}</p>
        </FormField>
        <FormField label={t('readiness.dateCertainty')} htmlFor={`${idPrefix}-date-certainty`}>
          <Select
            id={`${idPrefix}-date-certainty`}
            value={dateCertainty}
            onChange={(e) => onDateCertaintyChange(e.target.value)}
            className="w-full"
          >
            {DATE_CERTAINTIES.map((value) => (
              <option key={value} value={value}>
                {enumLabel(value)}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-neutral-500">{t(`readiness.dateHelp.${dateCertainty}`)}</p>
        </FormField>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
        <FormField label={t('readiness.availableFrom')} htmlFor={`${idPrefix}-available-from`}>
          <Input
            id={`${idPrefix}-available-from`}
            type="date"
            value={availableFrom}
            onChange={(e) => onAvailableFromChange(e.target.value)}
            className="w-full"
          />
          <p className="mt-1 text-xs text-neutral-500">{t('readiness.availableFromHelp')}</p>
        </FormField>
        <label className="flex items-start gap-2 text-sm text-neutral-300 select-none cursor-pointer sm:mt-7">
          <input
            type="checkbox"
            checked={isBlocked}
            onChange={(e) => onIsBlockedChange(e.target.checked)}
            className="mt-0.5 accent-violet-500"
          />
          <span>
            <span className="block">{t('readiness.blocked')}</span>
            <span className="block text-xs text-neutral-500">{t('readiness.blockedHelp')}</span>
          </span>
        </label>
      </div>

      {blockerOptions.length > 0 && (
        <FormField label={t('taskBlocker.label')} htmlFor={`${idPrefix}-blocked-by`}>
          <Select
            id={`${idPrefix}-blocked-by`}
            value={blockedByTaskId}
            onChange={(e) => onBlockedByChange(e.target.value)}
            className="w-full"
          >
            <option value="">{t('taskBlocker.none')}</option>
            {blockerOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-neutral-500">{t('taskBlocker.help')}</p>
        </FormField>
      )}
    </div>
  );
}
