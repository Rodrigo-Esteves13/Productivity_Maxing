import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import Button from '../UI/Button';
import Input from '../UI/Input';
import { CheckIcon, XIcon, PencilIcon } from '../UI/Icons';
import { useI18n } from '../../i18n/useI18n';
import { getApiMessage } from '../../lib/httpError';
import { editSharedEntry } from '../../api/notebookShareService';
import { parseEntryConflict } from '../../lib/notebookEntryConflict';
import CaseTransformBar from './CaseTransformBar';
import EntrySectionHeader from './entry/EntrySectionHeader';
import NotesCounter from './entry/NotesCounter';
import { MAX_TEXT_CONTENT_LENGTH } from './entry/notebookEntryConfig';
import { openLinkOnModClick } from '../../lib/ctrlClickLink';

const MAX_TITLE_LENGTH = 200;
const MAX_NOTE_LENGTH = 300;

interface SharedEntryEditFormProps {
  token: string;
  // CO_OWNER saves directly; EDITOR sends a suggestion for the owner to approve.
  isProposal: boolean;
  initialTitle: string;
  initialText: string;
  // Version read: a co-owner does not overwrite changes made afterwards.
  baseUpdatedAt?: string;
  // `applied` = true when the change was already applied (co-owner).
  onDone: (applied: boolean) => void;
  onCancel: () => void;
}

// Editing a shared entry: only title and notes (whiteboard,
// tables, photos and attachments remain owner only).
export default function SharedEntryEditForm({
  token,
  isProposal,
  initialTitle,
  initialText,
  baseUpdatedAt,
  onDone,
  onCancel,
}: SharedEntryEditFormProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState(initialTitle);
  const [text, setText] = useState(initialText);
  const [note, setNote] = useState('');
  // Version from when the form opened: a background page refresh
  // cannot advance it (otherwise it would overwrite without a 409).
  const [openedAt] = useState(baseUpdatedAt);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return setError(t('sharedEdit.titleRequired'));
    if (title === initialTitle && text === initialText) return setError(t('sharedEdit.noChanges'));

    setError('');
    setIsSaving(true);
    try {
      const result = await editSharedEntry(token, {
        title: title.trim(),
        textContent: text,
        note: isProposal ? note.trim() || undefined : undefined,
        baseUpdatedAt: isProposal ? undefined : openedAt,
      });
      onDone(result.applied);
    } catch (err) {
      // 409: the owner (or another co-owner) changed the lesson meanwhile. The typed
      // text stays in the form to copy before reloading.
      setError(parseEntryConflict(err) ? t('sharedEdit.conflict') : getApiMessage(err, t('sharedEdit.error')));
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
      <input
        value={title}
        maxLength={MAX_TITLE_LENGTH}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t('notebook.titlePlaceholder')}
        aria-label={t('sharedEdit.title')}
        className="min-w-0 w-full border-b border-transparent bg-transparent pb-1 font-serif text-2xl font-semibold leading-tight text-white placeholder-neutral-700 transition-colors focus:border-violet-500 focus:outline-none sm:text-3xl"
      />

      <section>
        <EntrySectionHeader icon={PencilIcon} title={t('sharedEdit.notes')} />
        <div className="mb-3">
          <CaseTransformBar textareaRef={textareaRef} textContent={text} onTextChange={setText} />
        </div>
        <textarea
          onClick={openLinkOnModClick}
          id="shared-edit-notes"
          ref={textareaRef}
          value={text}
          maxLength={MAX_TEXT_CONTENT_LENGTH}
          rows={10}
          onChange={(e) => setText(e.target.value)}
          className="notebook-ruled w-full resize-y rounded-lg border border-neutral-800 bg-neutral-950/50 p-3 font-serif text-base text-neutral-100 placeholder-neutral-700 focus:border-violet-500 focus:outline-none"
        />
        <NotesCounter text={text} />
      </section>

      {isProposal && (
        <Input
          label={t('sharedEdit.message')}
          value={note}
          maxLength={MAX_NOTE_LENGTH}
          onChange={(e) => setNote(e.target.value)}
        />
      )}

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="secondary" className="flex items-center gap-1.5 px-3 py-1.5 text-sm" onClick={onCancel}>
          <XIcon className="h-4 w-4" />
          {t('sharedEdit.cancel')}
        </Button>
        <Button type="submit" disabled={isSaving} className="flex items-center gap-1.5 px-3 py-1.5 text-sm disabled:opacity-50">
          <CheckIcon className="h-4 w-4" />
          {isProposal ? t('sharedEdit.send') : t('sharedEdit.save')}
        </Button>
      </div>
    </form>
  );
}
