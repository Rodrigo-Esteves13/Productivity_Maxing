import ToolbarButton from '../../UI/ToolbarButton';
import { CopyIcon, DuplicateIcon, PasteIcon, TrashIcon } from '../../UI/Icons';
import type { UseCanvasSelectionResult } from '../../../hooks/useCanvasSelection';
import { useI18n } from '../../../i18n/useI18n';

interface CanvasSelectionBarProps {
  selection: UseCanvasSelectionResult;
  onPasted: () => void;
}

// Box selection actions, floating in the bottom corner of the board: it does not
// push the board when switching tools and does not cover the top, where
// content usually starts. There are also Ctrl+C/V/D and Delete, but on
// phones and tablets there is no keyboard.
export default function CanvasSelectionBar({ selection, onPasted }: CanvasSelectionBarProps) {
  const { t } = useI18n();
  return (
    <div className="absolute bottom-2 right-2 flex flex-wrap items-center justify-end gap-1 rounded-lg bg-neutral-900/95 p-1 shadow-lg">
      <ToolbarButton onClick={selection.copy} disabled={!selection.hasSelection}>
        <CopyIcon className="h-4 w-4" />
        {t('canvas.copy')}
      </ToolbarButton>
      <ToolbarButton
        onClick={() => {
          selection.paste();
          onPasted();
        }}
        disabled={!selection.canPaste}
      >
        <PasteIcon className="h-4 w-4" />
        {t('canvas.paste')}
      </ToolbarButton>
      <ToolbarButton onClick={selection.duplicate} disabled={!selection.hasSelection}>
        <DuplicateIcon className="h-4 w-4" />
        {t('canvas.duplicate')}
      </ToolbarButton>
      <ToolbarButton tone="danger" onClick={selection.removeSelected} disabled={!selection.hasSelection}>
        <TrashIcon className="h-4 w-4" />
        {t('canvas.deleteSelection')}
      </ToolbarButton>
    </div>
  );
}
