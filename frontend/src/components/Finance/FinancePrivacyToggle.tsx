import Button from '../UI/Button';
import { EyeIcon, EyeOffIcon } from '../UI/Icons';
import { usePrivacyMode } from '../../hooks/usePrivacyMode';
import { useI18n } from '../../i18n/useI18n';

// Button in the Money header: hides the amounts on screen. The note explains it
// only hides what is seen (does not protect the data).
export default function FinancePrivacyToggle() {
  const { t } = useI18n();
  const { enabled, toggle } = usePrivacyMode();
  const Icon = enabled ? EyeOffIcon : EyeIcon;
  return (
    <div className="mb-4">
      <Button type="button" variant="secondary" size="sm" onClick={toggle} aria-pressed={enabled} className="inline-flex items-center gap-2">
        <Icon className="h-4 w-4" />
        {enabled ? t('finance.privacy.show') : t('finance.privacy.hide')}
      </Button>
      <p className="mt-1 text-xs text-neutral-500">{t('finance.privacy.note')}</p>
    </div>
  );
}
