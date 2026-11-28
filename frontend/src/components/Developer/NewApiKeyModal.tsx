import CopyButton from '../UI/CopyButton';
import { useI18n } from '../../i18n/useI18n';

interface NewApiKeyModalProps {
  apiKey: string;
  onClose: () => void;
}

// Shows the raw key exactly once, right after creating it. The backend
// only stores the hash. Closing this modal (or refreshing the page) loses the
// key forever, so the warning is very explicit and closing is always a
// conscious action by the user (no click outside or Escape closing by accident).
export default function NewApiKeyModal({ apiKey, onClose }: NewApiKeyModalProps) {
  const { t } = useI18n();
  return (
    <div className="motion-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div className="motion-modal bg-neutral-900 border border-neutral-800 rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="p-5 border-b border-neutral-800">
          <h2 className="text-lg font-bold text-white">{t('ui.yourNewApiKey')}</h2>
        </div>

        <div className="p-5">
          <p className="text-sm text-amber-400 mb-4">
            {t('ui.copyItNowForSecurity')}
          </p>

          <div className="flex items-center gap-2 mb-4">
            <code className="flex-1 bg-neutral-950 border border-neutral-800 rounded-lg px-3 py-2.5 text-sm text-violet-300 font-mono break-all">
              {apiKey}
            </code>
            <CopyButton text={apiKey} />
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold transition-colors"
          >
            {t('ui.iVeSavedIt')}
          </button>
        </div>
      </div>
    </div>
  );
}
