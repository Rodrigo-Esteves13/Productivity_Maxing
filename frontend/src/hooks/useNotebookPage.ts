import { useEffect, useMemo, useRef, useState } from 'react';
import { detectClassNow, upsertScheduleLink } from '../api/notebookService';
import { useAcademic } from '../context/useAcademic';
import { useI18n } from '../i18n/useI18n';
import { useFeedback } from '../context/useFeedback';
import { newEntryDateIso } from '../components/Notebook/entry/notebookEntryConfig';
import {
  adjacentEntries,
  buildFallbackTitle,
  fallbackArea,
  nextClassNumber as suggestClassNumber,
  shareBadges,
} from '../lib/notebookPage';
import useDocumentTitle from './useDocumentTitle';
import { useMyShares } from './useMyShares';
import { useNotebookAreas } from './useNotebookAreas';
import { useNotebookEntries } from './useNotebookEntries';
import { useNotebookEntryLink } from './useNotebookEntryLink';
import { useNotebookExport } from './useNotebookExport';
import { useNotebookSearch } from './useNotebookSearch';
import type { Area, NotebookEntry, NotebookEntrySummary, NotebookSearchResult } from '../types/models';

const LAST_AREA_KEY = 'pmaxing-notebook-area';

function readLastAreaId(): string | null {
  try {
    return window.localStorage.getItem(LAST_AREA_KEY);
  } catch {
    return null;
  }
}

function writeLastAreaId(id: string): void {
  try {
    window.localStorage.setItem(LAST_AREA_KEY, id);
  } catch {
    /* no storage (private mode): only the shortcut is lost */
  }
}

// State and actions of the notebook page.
export function useNotebookPage() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('notebook.title'));
  const { notify } = useFeedback();
  const { activePeriod, isViewingAllPeriods, isViewingAllPrograms } = useAcademic();
  // Same rule useTasksPage.ts uses for tasks: 'all' when the user is
  // deliberately viewing everything, otherwise the active period.
  const periodParam = isViewingAllPeriods || isViewingAllPrograms ? 'all' : activePeriod?.id;
  const groupByPeriod = Boolean(periodParam) && periodParam !== 'all';

  const { areas, isLoading: areasLoading, error: areasError, reload: reloadAreas } = useNotebookAreas(periodParam);
  // ?area=<id> opens that course notebook right away (Focus shortcut).
  // Without ?area, opens the last course the user was viewing.
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('area') ?? readLastAreaId(),
  );
  useEffect(() => {
    if (selectedAreaId) writeLastAreaId(selectedAreaId);
  }, [selectedAreaId]);
  const notebook = useNotebookEntries(selectedAreaId);
  const { entries, selectedId, selectEntry, createEntry } = notebook;
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  // An entry created just now (empty, nothing to spoil) opens in edit mode
  // right away - only existing entries open in read mode by default. Cleared
  // as soon as the user manually chooses another entry, so it does not reopen
  // in edit mode if they return to this one later in the same session.
  const [justCreatedEntryId, setJustCreatedEntryId] = useState<string | null>(null);
  // Remount the editor of the open entry (conflict resolved with the others'
  // version, unsaved copy restored), without leaving edit mode.
  const [reopened, setReopened] = useState<{ id: string; seq: number } | null>(null);

  const nextClassNumber = useMemo(() => suggestClassNumber(entries), [entries]);

  const selectedArea = areas.find((a) => a.id === selectedAreaId) ?? null;

  // The last saved course may no longer exist in this period: instead of an
  // empty screen asking "escolhe uma cadeira", opens the first one (those of
  // the period first).
  useEffect(() => {
    if (areasLoading || selectedArea) return;
    const fallback = fallbackArea(areas);
    if (fallback) setSelectedAreaId(fallback.id);
  }, [areasLoading, areas, selectedArea]);

  const myShares = useMyShares();
  const shareByEntry = useMemo(() => shareBadges(myShares.items), [myShares.items]);
  const sharedInArea = selectedArea
    ? myShares.items.filter((share) => share.areaId === selectedArea.id).length
    : 0;

  const adjacent = adjacentEntries(entries, selectedId);

  // Mobile: the list sits above the editor, so on choosing a note it jumps to
  // it (on wide screens they are side by side).
  const editorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedId || window.matchMedia('(min-width: 768px)').matches) return;
    // No animation for those who asked for less motion (system or Profile).
    const reduceMotion =
      document.documentElement.getAttribute('data-motion') === 'reduced' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    editorRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, [selectedId]);

  const exporter = useNotebookExport(selectedArea);

  const handleNewEntry = async () => {
    if (!selectedAreaId) return;
    setIsCreating(true);
    setCreateError('');
    try {
      // Only checks "is there a class now" at creation time, not in the background -
      // see the comment on NotebookService.detectClassNow in the backend.
      const detection = await detectClassNow(selectedAreaId).catch(() => ({
        occurrence: null,
        matchedByName: false,
      }));
      const isClassNow = Boolean(detection.occurrence);

      // Class found by name: links the course to the timetable so next time is
      // automatic. Silent failure (the lesson is created anyway).
      if (detection.occurrence && detection.matchedByName) {
        void upsertScheduleLink(selectedAreaId, detection.occurrence.subject).catch(() => undefined);
      }

      await createEntry({
        areaId: selectedAreaId,
        classOccurrenceId: detection.occurrence?.id,
        entryType: isClassNow ? 'CLASS' : 'NOTE',
        classNumber: isClassNow ? nextClassNumber : undefined,
        title: buildFallbackTitle(lang),
        date: newEntryDateIso(),
      }).then((created) => setJustCreatedEntryId(created.id));
    } catch {
      setCreateError(t('notebook.createError'));
    } finally {
      setIsCreating(false);
    }
  };

  const search = useNotebookSearch();

  // Manual choice in the list: stops opening the just created one in edit mode.
  const openFromList = (entry: NotebookEntrySummary) => {
    selectEntry(entry);
    setJustCreatedEntryId(null);
  };

  const selectArea = (area: Area) => {
    setSelectedAreaId(area.id);
    selectEntry(null);
  };

  // Note coming from outside the list (search or link): changes course too.
  const openElsewhere = (areaId: string, entry: NotebookEntry | NotebookEntrySummary) => {
    search.setSearchQuery('');
    setSelectedAreaId(areaId);
    selectEntry(entry);
    setJustCreatedEntryId(null);
  };

  const handleSelectSearchResult = (result: NotebookSearchResult) => openElsewhere(result.area.id, result);

  useNotebookEntryLink((entry) => openElsewhere(entry.areaId, entry));

  // Move to another course and follow the note there.
  const handleMoveEntry = async (id: string, areaId: string) => {
    const moved = await notebook.moveEntry(id, areaId);
    openElsewhere(areaId, moved);
    const name = areas.find((a) => a.id === areaId)?.name ?? '';
    notify(t('f7Study.notebook.moved', { name }), 'success');
  };

  const reopenEntry = (id: string) =>
    setReopened((prev) => ({ id, seq: prev?.id === id ? prev.seq + 1 : 1 }));

  return {
    ...notebook,
    ...exporter,
    ...adjacent,
    search,
    areas,
    areasLoading,
    areasError,
    reloadAreas,
    groupByPeriod,
    selectedAreaId,
    selectedArea,
    selectArea,
    isCreating,
    createError,
    justCreatedEntryId,
    reopened,
    reopenEntry,
    nextClassNumber,
    shareByEntry,
    sharedInArea,
    editorRef,
    handleNewEntry,
    handleMoveEntry,
    openFromList,
    handleSelectSearchResult,
  };
}

export type NotebookPageState = ReturnType<typeof useNotebookPage>;
