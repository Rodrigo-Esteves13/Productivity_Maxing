import type { AgendaItem } from './agenda';

// Color of each block type in the agenda: school (blue), work (yellow) and
// one-off events (pink). A one-off event is a shift with no location and not
// recurring (doctor, interview...). Before, it shared the work yellow
// and got confused with it. The same colors go to Google
// Calendar (COLOR_ID_BY_KIND in the backend). The times use shade 300 instead of
// 200 at 60%: in the light theme the transparency left them below 3:1.
export type AgendaTone = 'class' | 'work' | 'event';

export function getAgendaTone(item: AgendaItem): AgendaTone {
  if (item.kind === 'class') return 'class';
  const { commitmentId, isRecurring } = item.occurrence;
  return commitmentId === null && !isRecurring ? 'event' : 'work';
}

export const AGENDA_TONE_CLASSES: Record<AgendaTone, { card: string; title: string; meta: string; dot: string }> = {
  class: {
    card: 'bg-blue-950/30 border border-blue-900/40',
    title: 'text-blue-200',
    meta: 'text-blue-300',
    dot: 'bg-blue-400',
  },
  work: {
    card: 'bg-amber-950/30 border border-amber-900/40',
    title: 'text-amber-200',
    meta: 'text-amber-300',
    dot: 'bg-amber-400',
  },
  event: {
    card: 'bg-pink-950/30 border border-pink-900/40',
    title: 'text-pink-200',
    meta: 'text-pink-300',
    dot: 'bg-pink-400',
  },
};

export const AGENDA_TONE_LABEL_KEY: Record<AgendaTone, string> = {
  class: 'schedule.legend.class',
  work: 'schedule.legend.work',
  event: 'schedule.legend.event',
};
