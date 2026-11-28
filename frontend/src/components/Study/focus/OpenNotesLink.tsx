import { Link } from 'react-router-dom';
import { useI18n } from '../../../i18n/useI18n';

// Shortcut to the notebook of the session course. The Notebook reads ?area= on open.
export default function OpenNotesLink({ areaId }: { areaId: string | null | undefined }) {
  const { t } = useI18n();
  if (!areaId) return null;
  return (
    <Link
      to={`/notebook?area=${encodeURIComponent(areaId)}`}
      className="text-xs text-violet-400 underline decoration-dotted hover:text-violet-300 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
    >
      {t('ui.openNotesForThisSubject')}
    </Link>
  );
}
