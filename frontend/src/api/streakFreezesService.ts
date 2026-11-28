import api from './client';
import { notifyDomainChanged } from '../lib/domainEvents';

// Mirrors StreakFreezeRow / StreakFreezeStatus in the backend's
// study-sessions/streak-freezes.service.ts.
export interface StreakFreezeRow {
  id: string;
  dateKey: string;
  createdAt: string;
}

export interface StreakFreezeStatus {
  todayKey: string;
  freezes: StreakFreezeRow[];
  todayFreezeId: string | null;
  usedThisWeek: number;
  maxPerWeek: number;
  canFreezeToday: boolean;
}

export const getStreakFreezeStatus = async (): Promise<StreakFreezeStatus> => {
  const response = await api.get<StreakFreezeStatus>('/streak-freezes');
  return response.data;
};

// Without dateKey the backend uses today (Lisbon); only accepts today or yesterday.
export const createStreakFreeze = async (dateKey?: string): Promise<StreakFreezeRow> => {
  const response = await api.post<StreakFreezeRow>('/streak-freezes', dateKey ? { dateKey } : {});
  // The streak shown in other cards (Dashboard, Focus) changes with the rest day.
  notifyDomainChanged('studySessions');
  return response.data;
};

// Only today's rest day can be undone.
export const deleteStreakFreeze = async (id: string): Promise<void> => {
  await api.delete(`/streak-freezes/${id}`);
  notifyDomainChanged('studySessions');
};
