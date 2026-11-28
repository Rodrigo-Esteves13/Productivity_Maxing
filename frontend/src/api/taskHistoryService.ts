import api from './client';
import type { TaskChange } from '../lib/taskHistory';

// Change history of a task, in the order the backend returns.
export const getTaskChanges = async (taskId: string, signal?: AbortSignal): Promise<TaskChange[]> =>
  (await api.get<TaskChange[]>(`/tasks/${encodeURIComponent(taskId)}/changes`, { signal })).data;
