import { useState } from 'react';
import { notifyPermission, requestNotifyPermission, type NotifyPermission } from '../../../lib/focusAlerts';
import { useI18n } from '../../../i18n/useI18n';

// Without permission, the end of block and break only show in the tab itself. Tells
// the person before starting, with the button to enable (or how to unblock).
export default function NotifyPermissionHint() {
  const { t } = useI18n();
  const [permission, setPermission] = useState<NotifyPermission>(notifyPermission);

  if (permission === 'unsupported') return null;

  // The warnings depend on JS running in the page (no server push at the
  // end of the block): with the phone screen locked they only arrive on return.
  if (permission === 'granted') {
    return <p className="mt-1.5 text-[11px] text-neutral-500">{t('focus.notify.needsAppOpen')}</p>;
  }

  if (permission === 'denied') {
    return <p className="mt-1.5 text-[11px] text-amber-400">{t('focus.notify.blocked')}</p>;
  }

  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-amber-300">
      <span>{t('focus.notify.hint')}</span>
      <button
        type="button"
        onClick={() => void requestNotifyPermission().then(setPermission)}
        className="font-medium text-violet-400 hover:text-violet-300 hover:underline pointer-coarse:min-h-11"
      >
        {t('focus.notify.allow')}
      </button>
    </p>
  );
}
