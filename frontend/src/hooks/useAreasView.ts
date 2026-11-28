import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAcademic } from '../context/useAcademic';
import { useI18n } from '../i18n/useI18n';
import { filterAreas, hasActiveListQuery, sortAreaList, summarizeAreas } from '../lib/areaList';
import { splitAreaSections } from '../lib/areaSections';
import { scaleMax } from '../lib/gradeScale';
import useDocumentTitle from './useDocumentTitle';
import { useAreaOrder } from './useAreaOrder';
import { useAreaOverview } from './useAreaOverview';
import { useAreasPage } from './useAreasPage';

const SELECT_PARAM = 'select';
const SELECT_PARAM_ON = '1';

// State of the Areas page: data and actions (useAreasPage) plus the visible list.
export function useAreasView() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('nav.areas'));
  const page = useAreasPage();
  const { areas, search, filter, sort, selectMode, selectedIds, startSelecting } = page;

  // Command palette shortcut (/areas?select=1): opens already in selection mode.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantsSelect = searchParams.get(SELECT_PARAM) === SELECT_PARAM_ON;
  useEffect(() => {
    if (!wantsSelect) return;
    startSelecting();
    setSearchParams({}, { replace: true });
    // startSelecting is stable enough: only reacting to the parameter matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsSelect]);

  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [isOfficialCollapsed, setIsOfficialCollapsed] = useState(false);

  // Optional summary (tasks, risk, teachers): the areas appear first.
  const { byAreaId, isLoading: overviewLoading, failed: overviewFailed } = useAreaOverview();
  const { activeProgram, isViewingAllPrograms } = useAcademic();
  const gradeMax = activeProgram && !isViewingAllPrograms ? scaleMax(activeProgram.gradeScale) : null;

  const { sortAreas, moveArea, resetOrder, isCustom } = useAreaOrder();
  const ordered = useMemo(() => sortAreas(areas), [sortAreas, areas]);
  const isNarrowed = hasActiveListQuery({ search, filter });
  const visible = useMemo(
    () => sortAreaList(filterAreas(ordered, { search, filter }, byAreaId), sort, byAreaId, lang),
    [ordered, search, filter, sort, byAreaId, lang],
  );
  const summary = useMemo(() => summarizeAreas(areas, byAreaId), [areas, byAreaId]);

  // Drag only in manual order and outside selection mode. The swap uses the
  // full order, so it works even with the list filtered.
  const canReorder = sort === 'manual' && !selectMode;
  const reorder = (draggedId: string, targetId: string) =>
    moveArea(ordered.map((a) => a.id), draggedId, targetId);

  return {
    ...page,
    ...splitAreaSections(areas, visible),
    byAreaId,
    overviewLoading,
    overviewFailed,
    gradeMax,
    resetOrder,
    isCustomOrder: isCustom,
    visible,
    summary,
    isNarrowed,
    noResults: isNarrowed && areas.length > 0 && visible.length === 0,
    canReorder,
    reorder,
    selectedSet: new Set(selectedIds),
    isBulkOpen,
    setIsBulkOpen,
    isOfficialOpen: !isOfficialCollapsed || isNarrowed,
    toggleOfficial: () => setIsOfficialCollapsed((prev) => !prev),
  };
}

export type AreasViewState = ReturnType<typeof useAreasView>;
