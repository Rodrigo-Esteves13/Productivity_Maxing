// src/api/calendarFeedService.ts
import api from './client';
import type { CalendarFeedStatus } from '../types/models';
import { API_BASE_URL } from './apiBaseUrl';

export const getCalendarFeed = async (): Promise<CalendarFeedStatus> => {
  const response = await api.get<CalendarFeedStatus>('/calendar/feed');
  return response.data;
};

// Turns on the feed, or ROTATES the secret (the old link stops working).
export const enableCalendarFeed = async (): Promise<CalendarFeedStatus> => {
  const response = await api.post<CalendarFeedStatus>('/calendar/feed');
  return response.data;
};

export const disableCalendarFeed = async (): Promise<CalendarFeedStatus> => {
  const response = await api.delete<CalendarFeedStatus>('/calendar/feed');
  return response.data;
};

// tasksOnly: only the task deadlines (?only=tasks), without classes/shifts/study.
export const feedUrl = (token: string, tasksOnly = false): string =>
  `${API_BASE_URL}/feed/${token}.ics${tasksOnly ? '?only=tasks' : ''}`;
// webcal:// opens the calendar app directly (Apple/Outlook).
export const feedWebcalUrl = (token: string, tasksOnly = false): string =>
  feedUrl(token, tasksOnly).replace(/^https?:/, 'webcal:');
