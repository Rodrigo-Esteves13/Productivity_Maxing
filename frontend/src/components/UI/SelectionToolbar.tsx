import { useI18n } from '../../i18n/useI18n';

interface SelectionToolbarProps {
  selectedCount: number;
  // How many can be selected at once (list total or a limit).
  selectableCount: number;
  onSelectAll: () => void;
  onSelectNone: () => void;
  className?: string;
}

// "Select all / none" for lists with checkboxes (task packs when creating
// and importing). Each button is disabled when it no longer does
// anything.
export default function SelectionToolbar({
  selectedCount,
  selectableCount,
  onSelectAll,
  onSelectNone,
  className = '',
}: SelectionToolbarProps) {
  const { t } = useI18n();
  const buttonClass =
    'text-xs font-medium text-violet-400 hover:text-violet-300 pointer-coarse:min-h-11 pointer-coarse:min-w-11 disabled:text-neutral-600 disabled:cursor-not-allowed';
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <button type="button" className={buttonClass} disabled={selectedCount >= selectableCount} onClick={onSelectAll}>
        {t('common.selectAll')}
      </button>
      <span aria-hidden="true" className="text-neutral-700">
        |
      </span>
      <button type="button" className={buttonClass} disabled={selectedCount === 0} onClick={onSelectNone}>
        {t('common.selectNone')}
      </button>
    </div>
  );
}
