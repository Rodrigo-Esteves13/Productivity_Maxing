import { useEffect, useState } from 'react';
import { getScheduleLink, upsertScheduleLink, removeScheduleLink } from '../../api/notebookService';
import { CheckIcon, XIcon } from '../UI/Icons';
import { useI18n } from '../../i18n/useI18n';
import { fillNodes } from '../../i18n/fillNodes';

interface NotebookScheduleLinkProps {
  areaId: string;
}

// Small widget, collapsible in practice (only appears when there is no
// link yet, or when the user clicks to edit). Most
// visits to the notebook do not need to touch this, only the first time per
// course.
export default function NotebookScheduleLink({ areaId }: NotebookScheduleLinkProps) {
  const { t } = useI18n();
  const [linkedSubject, setLinkedSubject] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    getScheduleLink(areaId)
      .then((result) => {
        if (cancelled) return;
        setLinkedSubject(result.scheduleSubject);
        setDraft(result.scheduleSubject ?? '');
      })
      .catch(() => {
        /* silent: this is only the automatic suggestion, it must never block
           the rest of the notebook if it fails */
      });
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  const handleSave = async () => {
    if (!draft.trim()) return;
    setIsSaving(true);
    setError('');
    try {
      await upsertScheduleLink(areaId, draft.trim());
      setLinkedSubject(draft.trim());
      setIsEditing(false);
    } catch {
      setError(t('ui.thatSubjectTextIsAlready'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    setError('');
    try {
      await removeScheduleLink(areaId);
    } catch {
      // Stays in edit mode so the error appears next to the button.
      setError(t('notebook.scheduleLink.removeError'));
      setIsEditing(true);
      return;
    }
    setLinkedSubject(null);
    setDraft('');
    setIsEditing(false);
  };

  if (!isEditing && linkedSubject) {
    return (
      <p className="text-xs text-neutral-500">
        {fillNodes(t('ui.autoDetectsClassesTagged'), {
          subject: (
            <span className="rounded bg-neutral-800 px-1.5 py-0.5 font-mono text-neutral-300">
              {linkedSubject}
            </span>
          ),
        })}{' '}
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="text-violet-400 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center pointer-coarse:items-center"
        >
          {t('ui.change')}
        </button>
      </p>
    );
  }

  if (!isEditing) {
    return (
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className="text-xs text-violet-400 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
      >
        {t('ui.linkThisSubjectToYour')}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={t('ui.subjectTextAsItAppears')}
        aria-label={t('ui.subjectTextAsItAppears')}
        className="w-full sm:w-64 rounded-md border border-neutral-800 bg-neutral-900 px-2 py-1 pointer-coarse:min-h-11 text-xs text-neutral-100 placeholder-neutral-600 focus:border-violet-500 focus:outline-none"
      />
      <button
        type="button"
        onClick={handleSave}
        disabled={isSaving}
        className="rounded-md p-1 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center pointer-coarse:min-w-11 pointer-coarse:justify-center text-violet-400 hover:bg-neutral-800 disabled:opacity-50"
        aria-label={t('ui.saveLink')}
      >
        <CheckIcon className="h-3.5 w-3.5" />
      </button>
      {linkedSubject && (
        <button
          type="button"
          onClick={handleRemove}
          className="rounded-md p-1 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center pointer-coarse:min-w-11 pointer-coarse:justify-center text-red-400 hover:bg-neutral-800"
          aria-label={t('ui.removeLink')}
        >
          <XIcon className="h-3.5 w-3.5" />
        </button>
      )}
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  );
}
