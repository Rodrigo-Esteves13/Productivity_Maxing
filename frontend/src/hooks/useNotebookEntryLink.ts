import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getNotebookEntry } from '../api/notebookService';
import { useFeedback } from '../context/useFeedback';
import { useI18n } from '../i18n/useI18n';
import { clearPendingNotebookEntry } from '../lib/pendingNotebookEntry';
import { rememberSharePanelOpen } from './useEntryShare';
import type { NotebookEntry } from '../types/models';

// Opens the note requested in the URL (?entry=<id>).
export function useNotebookEntryLink(onOpen: (entry: NotebookEntry) => void): void {
  const { t } = useI18n();
  const { notify } = useFeedback();

  // Leftover from old versions: the Command Palette left the entry in
  // sessionStorage. Now it uses ?entry=<id>; clears any leftover snapshot so
  // an old copy is never opened.
  useEffect(() => {
    clearPendingNotebookEntry();
  }, []);

  // ?entry=<id>(&share=1): coming from Social, from a shared note or from a
  // push notice. Opens the note (and the share panel) and clears the URL, so
  // an F5 after switching note does not go back to this one.
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedEntryId = searchParams.get('entry');
  const linkedShare = searchParams.get('share') === '1';
  useEffect(() => {
    if (!linkedEntryId) return undefined;
    if (linkedShare) rememberSharePanelOpen();
    let cancelled = false;
    getNotebookEntry(linkedEntryId)
      .then((entry) => {
        if (cancelled) return;
        onOpen(entry);
      })
      // Deleted note (or no access): warns instead of staying silent.
      .catch(() => {
        if (!cancelled) notify(t('ux4notes.notebook.entryNotFound'), 'error');
      })
      .finally(() => {
        if (!cancelled) setSearchParams({}, { replace: true });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reacts to the link
  }, [linkedEntryId, linkedShare]);
}
