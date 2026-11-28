import { useMemo } from 'react';
import { countWords } from '../../../lib/wordCount';
import { useI18n } from '../../../i18n/useI18n';
import { MAX_TEXT_CONTENT_LENGTH } from './notebookEntryConfig';

interface NotesCounterProps {
  text: string;
  max?: number;
}

// Words and characters/limit below a notes box. Shared
// by the owner editor and the editor of whoever received the shared note.
export default function NotesCounter({ text, max = MAX_TEXT_CONTENT_LENGTH }: NotesCounterProps) {
  const { t, lang } = useI18n();
  const wordCount = useMemo(() => countWords(text), [text]);
  const isOverLimit = text.length > max;

  return (
    <p className="mt-1 flex justify-end gap-3 text-[11px] tabular-nums text-neutral-500">
      <span>{t('notebook.notes.words', { count: wordCount.toLocaleString(lang) })}</span>
      <span className={isOverLimit ? 'text-red-400' : undefined}>
        {t('notebook.notes.chars', {
          count: text.length.toLocaleString(lang),
          max: max.toLocaleString(lang),
        })}
      </span>
    </p>
  );
}
