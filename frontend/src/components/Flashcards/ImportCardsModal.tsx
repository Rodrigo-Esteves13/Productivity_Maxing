import { useMemo, useState } from 'react';
import Modal from '../UI/Modal';
import Button from '../UI/Button';
import Select from '../UI/Select';
import Textarea from '../UI/Textarea';
import ToggleRow from '../UI/ToggleRow';
import { useI18n } from '../../i18n/useI18n';
import { parseFlashcardText, withReverseCards } from '../../lib/flashcardImport';
import type { Area } from '../../types/models';

interface ImportCardsModalProps {
  areas: Area[];
  existingFronts: string[];
  // Total of the user's cards (global limit).
  existingCount: number;
  defaultAreaId: string | null;
  onImport: (cards: { front: string; back: string }[], areaId: string | null) => Promise<boolean>;
  onClose: () => void;
}

const PREVIEW_ROWS = 5;

// Paste "front<TAB>back" text (Quizlet, Anki, spreadsheet), see the
// summary and import all at once. The parent remounts (key) on each opening.
export default function ImportCardsModal({ areas, existingFronts, existingCount, defaultAreaId, onImport, onClose }: ImportCardsModalProps) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [areaId, setAreaId] = useState<string | null>(defaultAreaId);
  const [isSaving, setIsSaving] = useState(false);
  const [reverse, setReverse] = useState(false);
  const parsed = useMemo(() => parseFlashcardText(text, existingFronts), [text, existingFronts]);
  const plan = useMemo(
    () => withReverseCards(parsed.cards, existingFronts, existingCount),
    [parsed.cards, existingFronts, existingCount],
  );
  const finalCards = reverse ? plan.cards : parsed.cards;
  const reverseSkipped = plan.skippedTooLong + plan.skippedDuplicate + plan.skippedOverCap;
  const canImport = finalCards.length > 0 && !isSaving;

  const submit = async () => {
    if (!canImport) return;
    setIsSaving(true);
    const ok = await onImport(finalCards, areaId);
    setIsSaving(false);
    if (ok) onClose();
  };

  return (
    <Modal isOpen onClose={onClose} title={t('flashcardImport.title')} isDirty={text.trim() !== '' && !isSaving}>
      <div className="space-y-3">
        <p className="text-sm text-neutral-400">{t('flashcardImport.help')}</p>
        <Textarea
          label={t('flashcardImport.text')}
          rows={8}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('flashcardImport.placeholder')}
        />
        <Select label={t('flashcards.area')} value={areaId ?? ''} onChange={(e) => setAreaId(e.target.value || null)}>
          <option value="">{t('flashcards.noArea')}</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </Select>
        <ToggleRow
          variant="inline"
          label={t('flashcards.reverse')}
          description={t('flashcards.reverseHelp')}
          checked={reverse}
          onChange={setReverse}
        />
        {text.trim() !== '' && (
          <div className="rounded-lg border border-neutral-800 p-3 text-sm" role="status">
            <p className="text-neutral-200">
              {t('flashcardImport.summary', { ready: parsed.cards.length, skipped: parsed.skipped.length })}
            </p>
            {reverse && (
              <p className="mt-1 text-neutral-300">
                {t('flashcardImport.reverseSummary', { added: plan.reverseCount, skipped: reverseSkipped })}
              </p>
            )}
            {reverse && plan.skippedTooLong > 0 && (
              <p className="mt-1 text-xs text-amber-300">
                {t('flashcardImport.reverseTooLong', { count: plan.skippedTooLong })}
              </p>
            )}
            <ul className="mt-2 space-y-1 text-xs text-neutral-400">
              {parsed.cards.slice(0, PREVIEW_ROWS).map((card) => (
                <li key={card.front} className="truncate" title={`${card.front} / ${card.back}`}>
                  {card.front} / {card.back}
                </li>
              ))}
              {parsed.skipped.slice(0, PREVIEW_ROWS).map((skip) => (
                <li key={`skip-${skip.line}`} className="text-amber-300">
                  {t(`flashcardImport.skip.${skip.reason}`, { line: skip.line })}
                </li>
              ))}
              {parsed.skipped.length > PREVIEW_ROWS && (
                <li className="text-amber-300">
                  {t('ux4study.skippedMore', { count: parsed.skipped.length - PREVIEW_ROWS })}
                </li>
              )}
            </ul>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="button" size="sm" disabled={!canImport} onClick={() => void submit()}>
            {t('flashcardImport.action', { count: finalCards.length })}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
