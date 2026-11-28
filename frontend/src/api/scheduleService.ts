// src/api/scheduleService.ts
import api from './client';
import type {
  ClassOccurrence,
  SubjectAttendance,
  StudyVsClass,
  EctsWorkload,
  CommuteMode,
  ImportScheduleRow,
  ImportScheduleResult,
} from '../types/models';

export const importSchedule = async (
  occurrences: ImportScheduleRow[],
): Promise<ImportScheduleResult> => {
  const response = await api.post<ImportScheduleResult>('/schedule/import', {
    occurrences,
  });
  return response.data;
};

// `from`/`to` as "YYYY-MM-DD": the backend expands `to` to the end of that
// day (see ScheduleService.findRange), so passing the same date in
// `from` and `to` already returns that whole day's classes.
export const getSchedule = async (
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<ClassOccurrence[]> => {
  const response = await api.get<ClassOccurrence[]>('/schedule', {
    params: { from, to },
    signal,
  });
  return response.data;
};

// Attendance for a class: true = attended, false = missed, null = clear.
export const setClassAttendance = async (
  id: string,
  attended: boolean | null,
): Promise<void> => {
  await api.patch(`/schedule/${encodeURIComponent(id)}/attendance`, { attended });
};

// Class that did not happen (teacher absent): struck through in the grid, frees the time
// in the plan and clears attendance. false restores it to normal.
export const setClassCancelled = async (
  id: string,
  cancelled: boolean,
): Promise<{ id: string; cancelled: boolean; attended: boolean | null }> => {
  const response = await api.patch(`/schedule/${encodeURIComponent(id)}/cancelled`, { cancelled });
  return response.data as { id: string; cancelled: boolean; attended: boolean | null };
};

// Attendance per subject between from/to ("YYYY-MM-DD"); the backend cuts at today.
export const getAttendanceSummary = async (
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<SubjectAttendance[]> => {
  const response = await api.get<SubjectAttendance[]>('/schedule/attendance', {
    params: { from, to },
    signal,
  });
  return response.data;
};

export const getStudyVsClass = async (
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<StudyVsClass> => {
  const response = await api.get<StudyVsClass>('/schedule/study-vs-class', {
    params: { from, to },
    signal,
  });
  return response.data;
};

// Deletes the imported schedule (all, or only between from/to "YYYY-MM-DD").
// Does not touch shifts or notebook entries.
export const deleteImportedClasses = async (
  range?: { from: string; to: string },
): Promise<{ deleted: number }> => {
  const response = await api.delete<{ deleted: number }>('/schedule', {
    params: range,
  });
  return response.data;
};

export const estimateCommute = async (
  homeAddress: string,
  campusAddress: string,
  mode: CommuteMode,
): Promise<{
  homeAddress: string;
  campusAddress: string;
  commuteMinutes: number;
  commuteMode: CommuteMode;
}> => {
  const response = await api.post('/schedule/commute/estimate', {
    homeAddress,
    campusAddress,
    mode,
  });
  return response.data;
};

export const getEctsWorkload = async (
  from: string,
  to: string,
  periodId?: string,
  signal?: AbortSignal,
): Promise<EctsWorkload> => {
  const response = await api.get<EctsWorkload>('/schedule/ects-workload', {
    params: { from, to, ...(periodId ? { periodId } : {}) },
    signal,
  });
  return response.data;
};

// Class created or edited by hand (without .ics). `date` is "YYYY-MM-DD".
export interface ClassInput {
  date: string;
  startMinutes: number;
  endMinutes: number;
  subject: string;
  location?: string;
  professor?: string;
}

export const createClass = async (input: ClassInput): Promise<ClassOccurrence> => {
  const response = await api.post<ClassOccurrence>('/schedule/class', input);
  return response.data;
};

// empty location/professor clear the field on the server.
export const updateClass = async (id: string, changes: Partial<ClassInput>): Promise<ClassOccurrence> => {
  const response = await api.patch<ClassOccurrence>(`/schedule/${encodeURIComponent(id)}`, changes);
  return response.data;
};

export const deleteClass = async (id: string): Promise<void> => {
  await api.delete(`/schedule/${encodeURIComponent(id)}`);
};
