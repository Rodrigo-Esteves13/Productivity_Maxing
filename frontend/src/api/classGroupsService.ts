import api from './client';
import type {
  ClassGroupAnnouncement,
  ClassGroupDetail,
  ClassGroupFile,
  ClassGroupInvite,
  ClassGroupLinkedArea,
  ClassGroupLinkedEntry,
  ClassGroupLinkedEntrySummary,
  ClassGroupNote,
  ClassGroupNoteSearchResult,
  ClassGroupNoteSummary,
  ClassGroupPack,
  ClassGroupSummary,
} from '../types/models';

const base = (classGroupId: string) => `/classes/${encodeURIComponent(classGroupId)}`;

export const getMyClassGroups = async (): Promise<ClassGroupSummary[]> => (await api.get<ClassGroupSummary[]>('/classes')).data;

export const createClassGroup = async (input: { name: string; description?: string }): Promise<{ id: string }> =>
  (await api.post<{ id: string }>('/classes', input)).data;

export const joinClassGroup = async (code: string): Promise<{ id: string }> =>
  (await api.post<{ id: string }>('/classes/join', { code })).data;

// Convites diretos (um amigo; um admin pode usar o email de qualquer conta).
export const inviteToClassGroup = async (classGroupId: string, input: { userId?: string; email?: string }): Promise<void> => {
  await api.post(`${base(classGroupId)}/invites`, input);
};

export const getClassGroupInvites = async (): Promise<ClassGroupInvite[]> =>
  (await api.get<ClassGroupInvite[]>('/classes/invites')).data;

export const acceptClassGroupInvite = async (inviteId: string): Promise<{ id: string }> =>
  (await api.post<{ id: string }>(`/classes/invites/${encodeURIComponent(inviteId)}/accept`)).data;

export const declineClassGroupInvite = async (inviteId: string): Promise<void> => {
  await api.delete(`/classes/invites/${encodeURIComponent(inviteId)}`);
};

export const getClassGroup = async (classGroupId: string): Promise<ClassGroupDetail> =>
  (await api.get<ClassGroupDetail>(base(classGroupId))).data;

export const updateClassGroup = async (
  classGroupId: string,
  input: { name?: string; description?: string; membersCanEditNotes?: boolean },
): Promise<ClassGroupDetail> => (await api.patch<ClassGroupDetail>(base(classGroupId), input)).data;

export const deleteClassGroup = async (classGroupId: string): Promise<void> => {
  await api.delete(base(classGroupId));
};

export const regenerateInviteCode = async (classGroupId: string): Promise<{ inviteCode: string }> =>
  (await api.post<{ inviteCode: string }>(`${base(classGroupId)}/invite-code`)).data;

export const leaveClassGroup = async (classGroupId: string): Promise<{ left: boolean; deleted: boolean }> =>
  (await api.post<{ left: boolean; deleted: boolean }>(`${base(classGroupId)}/leave`)).data;

export const removeClassGroupMember = async (classGroupId: string, userId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/members/${encodeURIComponent(userId)}`);
};

export const transferRepresentative = async (classGroupId: string, userId: string): Promise<ClassGroupDetail> =>
  (await api.put<ClassGroupDetail>(`${base(classGroupId)}/representative`, { userId })).data;

export const getAnnouncements = async (classGroupId: string): Promise<ClassGroupAnnouncement[]> =>
  (await api.get<ClassGroupAnnouncement[]>(`${base(classGroupId)}/announcements`)).data;

export const createAnnouncement = async (classGroupId: string, input: { title: string; body: string }): Promise<void> => {
  await api.post(`${base(classGroupId)}/announcements`, input);
};

export const deleteAnnouncement = async (classGroupId: string, announcementId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/announcements/${encodeURIComponent(announcementId)}`);
};

export const getClassGroupNotes = async (classGroupId: string): Promise<ClassGroupNoteSummary[]> =>
  (await api.get<ClassGroupNoteSummary[]>(`${base(classGroupId)}/notes`)).data;

export const createClassGroupNote = async (classGroupId: string, title: string): Promise<ClassGroupNote> =>
  (await api.post<ClassGroupNote>(`${base(classGroupId)}/notes`, { title })).data;

export const getClassGroupNote = async (classGroupId: string, noteId: string): Promise<ClassGroupNote> =>
  (await api.get<ClassGroupNote>(`${base(classGroupId)}/notes/${encodeURIComponent(noteId)}`)).data;

// 409 quando alguem gravou depois de baseVersion: o corpo traz `current`.
export const saveClassGroupNote = async (
  classGroupId: string,
  noteId: string,
  input: { title: string; content: string; baseVersion: number },
): Promise<ClassGroupNote> => (await api.put<ClassGroupNote>(`${base(classGroupId)}/notes/${encodeURIComponent(noteId)}`, input)).data;

export const deleteClassGroupNote = async (classGroupId: string, noteId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/notes/${encodeURIComponent(noteId)}`);
};

export const getClassGroupFiles = async (classGroupId: string): Promise<ClassGroupFile[]> =>
  (await api.get<ClassGroupFile[]>(`${base(classGroupId)}/files`)).data;

export const uploadClassGroupFile = async (classGroupId: string, file: File): Promise<void> => {
  const formData = new FormData();
  formData.append('file', file);
  await api.post(`${base(classGroupId)}/files`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
};

export const deleteClassGroupFile = async (classGroupId: string, fileId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/files/${encodeURIComponent(fileId)}`);
};

export const getClassGroupPacks = async (classGroupId: string): Promise<ClassGroupPack[]> =>
  (await api.get<ClassGroupPack[]>(`${base(classGroupId)}/packs`)).data;

export const shareClassGroupPack = async (classGroupId: string, packId: string): Promise<void> => {
  await api.post(`${base(classGroupId)}/packs`, { packId });
};

export const unshareClassGroupPack = async (classGroupId: string, linkId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/packs/${encodeURIComponent(linkId)}`);
};

export const getLinkedAreas = async (classGroupId: string): Promise<ClassGroupLinkedArea[]> =>
  (await api.get<ClassGroupLinkedArea[]>(`${base(classGroupId)}/linked-areas`)).data;

export const linkArea = async (classGroupId: string, areaId: string): Promise<void> => {
  await api.post(`${base(classGroupId)}/linked-areas`, { areaId });
};

export const unlinkArea = async (classGroupId: string, linkId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/linked-areas/${encodeURIComponent(linkId)}`);
};

export const getLinkedEntries = async (classGroupId: string, linkId: string): Promise<ClassGroupLinkedEntrySummary[]> =>
  (await api.get<ClassGroupLinkedEntrySummary[]>(`${base(classGroupId)}/linked-areas/${encodeURIComponent(linkId)}/entries`))
    .data;

export const getLinkedEntry = async (classGroupId: string, linkId: string, entryId: string): Promise<ClassGroupLinkedEntry> =>
  (
    await api.get<ClassGroupLinkedEntry>(
      `${base(classGroupId)}/linked-areas/${encodeURIComponent(linkId)}/entries/${encodeURIComponent(entryId)}`,
    )
  ).data;

// Pesquisa global (Ctrl+K) nas notas das classGroups de que sou membro.
export const searchClassGroupNotes = async (q: string): Promise<ClassGroupNoteSearchResult[]> =>
  (await api.get<ClassGroupNoteSearchResult[]>('/classes/search', { params: { q } })).data;

// Horario partilhado da classGroup (cada membro escolhe partilhar o seu).
export interface ClassGroupScheduleClass {
  subject: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  location: string | null;
  sharedBy: number;
  inMine: boolean;
}

export interface ClassGroupSchedule {
  sharing: boolean;
  sharers: number;
  classes: ClassGroupScheduleClass[];
}

export const getClassGroupSchedule = async (classGroupId: string): Promise<ClassGroupSchedule> =>
  (await api.get<ClassGroupSchedule>(`/classes/${encodeURIComponent(classGroupId)}/schedule`)).data;

export const setClassGroupScheduleSharing = async (classGroupId: string, share: boolean): Promise<void> => {
  await api.patch(`/classes/${encodeURIComponent(classGroupId)}/schedule/sharing`, { share });
};

export const copyClassGroupSubject = async (classGroupId: string, subject: string): Promise<{ copied: number }> =>
  (await api.post<{ copied: number }>(`/classes/${encodeURIComponent(classGroupId)}/schedule/copy`, { subject })).data;

// Licenciatura partilhada: copia da estrutura do Grades (sem notas).
export interface ClassGroupProgramPeriod {
  name: string;
  startDate: string;
  endDate: string | null;
  courses: { name: string; credits: number | null; components: { name: string; weightPercentage: number }[] }[];
}

export interface ClassGroupProgram {
  id: string;
  name: string;
  sharedById: string;
  sharedByName: string | null;
  createdAt: string;
  snapshot: { gradeScale: string; periods: ClassGroupProgramPeriod[] };
}

export const getClassGroupPrograms = async (classGroupId: string): Promise<ClassGroupProgram[]> =>
  (await api.get<ClassGroupProgram[]>(`/classes/${encodeURIComponent(classGroupId)}/programs`)).data;

export const shareClassGroupProgram = async (classGroupId: string, programId: string): Promise<void> => {
  await api.post(`/classes/${encodeURIComponent(classGroupId)}/programs`, { programId });
};

export const removeClassGroupProgram = async (classGroupId: string, linkId: string): Promise<void> => {
  await api.delete(`/classes/${encodeURIComponent(classGroupId)}/programs/${encodeURIComponent(linkId)}`);
};

export const importClassGroupProgram = async (
  classGroupId: string,
  linkId: string,
): Promise<{ programId: string; periods: number; courses: number }> =>
  (await api.post(`/classes/${encodeURIComponent(classGroupId)}/programs/${encodeURIComponent(linkId)}/import`)).data;

export type ClassGroupDeadlineKind = 'FREQUENCIA' | 'TRABALHO_PRATICO';

export interface ClassGroupDeadline {
  id: string;
  title: string;
  subject: string;
  dueAt: string;
  weightPercentage: number | null;
  kind: ClassGroupDeadlineKind;
  createdById: string | null;
  createdByName: string | null;
  myTaskId: string | null;
  addedCount: number;
}

export interface ClassGroupDeadlineInput {
  title: string;
  subject: string;
  dueAt: string;
  weightPercentage: number | null;
  kind: ClassGroupDeadlineKind;
}

export const getClassGroupDeadlines = async (classGroupId: string): Promise<ClassGroupDeadline[]> =>
  (await api.get<ClassGroupDeadline[]>(`${base(classGroupId)}/deadlines`)).data;

export const createClassGroupDeadline = async (classGroupId: string, input: ClassGroupDeadlineInput): Promise<void> => {
  await api.post(`${base(classGroupId)}/deadlines`, input);
};

export const updateClassGroupDeadline = async (
  classGroupId: string,
  deadlineId: string,
  input: Partial<ClassGroupDeadlineInput>,
): Promise<void> => {
  await api.patch(`${base(classGroupId)}/deadlines/${encodeURIComponent(deadlineId)}`, input);
};

export const removeClassGroupDeadline = async (classGroupId: string, deadlineId: string): Promise<void> => {
  await api.delete(`${base(classGroupId)}/deadlines/${encodeURIComponent(deadlineId)}`);
};

export const adoptClassGroupDeadline = async (
  classGroupId: string,
  deadlineId: string,
  areaId: string,
): Promise<{ taskId: string }> =>
  (await api.post<{ taskId: string }>(`${base(classGroupId)}/deadlines/${encodeURIComponent(deadlineId)}/adopt`, { areaId }))
    .data;
