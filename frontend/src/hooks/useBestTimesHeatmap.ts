import { getStudyHeatmap } from '../api/studySessionsService';
import type { HeatmapCell } from '../types/models';
import { translateNow } from '../i18n/translate';
import { useFetch } from './useFetch';

const NO_CELLS: HeatmapCell[] = [];
const fetchHeatmap = () => getStudyHeatmap();

// `refreshKey`: when it changes (e.g. the active session ended), requests
// the heatmap again, so the just saved session appears without reloading
// the page. The refetch is silent: the card keeps its data.
export function useBestTimesHeatmap(refreshKey?: string | null) {
  const { data, isLoading, hasError } = useFetch(fetchHeatmap, { refreshKey, clearErrorOnStart: true });
  const cells = data ?? NO_CELLS;
  const error = hasError ? translateNow('hook.couldNotLoadTheHeatmap') : '';
  const hasAnyData = cells.some((cell) => cell.sessionCount > 0);

  return { cells, isLoading, error, hasAnyData };
}
