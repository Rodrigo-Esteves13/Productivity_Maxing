import { usePersistedState, type PersistedCodec } from './usePersistedState';

export type ScheduleView = 'week' | 'month';

export const SCHEDULE_VIEWS: readonly ScheduleView[] = ['week', 'month'];
const DEFAULT_VIEW: ScheduleView = 'week';
const STORAGE_KEY = 'pm-schedule-view';

export function isScheduleView(value: string | null): value is ScheduleView {
  return SCHEDULE_VIEWS.some((view) => view === value);
}

const CODEC: PersistedCodec<ScheduleView> = {
  parse: (raw) => (isScheduleView(raw) ? raw : DEFAULT_VIEW),
};

// Week or month in Schedule. Same format as useTableDensity: local preference,
// saved only for convenience, and the week remains the default for anyone who
// never touched the button.
export function useScheduleView() {
  const [view, setView] = usePersistedState(STORAGE_KEY, CODEC);

  return { view, setView };
}
