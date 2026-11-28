import { useCallback, useState } from 'react';
import {
  createClassGroup,
  getAnnouncements,
  getLinkedAreas,
  getClassGroupPacks,
  getMyClassGroups,
  getClassGroupInvites,
  getClassGroup,
  getClassGroupFiles,
  getClassGroupNote,
  getClassGroupNotes,
  joinClassGroup,
  saveClassGroupNote,
} from '../api/classGroupsService';
import type { ClassGroupNote } from '../types/models';
import { getApiMessage } from '../lib/httpError';
import { useLoadOnce } from './useLoadOnce';
import { useVersionedDoc, type VersionedSnapshot } from './useVersionedDoc';

// Hook for a classGroup resource, with a stable fetcher per classGroupId (F-33).
function makeClassGroupHook<T>(load: (classGroupId: string) => Promise<T>) {
  return function useClassGroupResource(classGroupId: string) {
    const fetcher = useCallback(() => load(classGroupId), [classGroupId]);
    return useLoadOnce(fetcher);
  };
}

// List of my classGroups.
export const useMyClassGroups = () => useLoadOnce(getMyClassGroups);
export const useClassGroupInvites = () => useLoadOnce(getClassGroupInvites);

// Action with "running" state and backend error message. Used by the
// ClassGroup forms and buttons.
export function useClassGroupAction<A extends unknown[], R>(run: (...args: A) => Promise<R>, fallbackError: string) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');

  const execute = useCallback(
    async (...args: A): Promise<R | null> => {
      setIsBusy(true);
      setError('');
      try {
        return await run(...args);
      } catch (err) {
        setError(getApiMessage(err, fallbackError));
        return null;
      } finally {
        setIsBusy(false);
      }
    },
    [run, fallbackError],
  );

  return { execute, isBusy, error, clearError: () => setError('') };
}

export const useCreateClassGroup = (fallbackError: string) => useClassGroupAction(createClassGroup, fallbackError);
export const useJoinClassGroup = (fallbackError: string) => useClassGroupAction(joinClassGroup, fallbackError);

export const useClassGroupDetail = makeClassGroupHook(getClassGroup);
export const useClassGroupAnnouncements = makeClassGroupHook(getAnnouncements);
export const useClassGroupNotes = makeClassGroupHook(getClassGroupNotes);
export const useClassGroupFiles = makeClassGroupHook(getClassGroupFiles);
export const useClassGroupPacks = makeClassGroupHook(getClassGroupPacks);
export const useClassGroupLinkedAreas = makeClassGroupHook(getLinkedAreas);

export interface ClassGroupNoteDraft {
  title: string;
  content: string;
}

const toSnapshot = (note: ClassGroupNote): VersionedSnapshot<ClassGroupNoteDraft> => ({
  doc: { title: note.title, content: note.content },
  version: note.version,
});

function parseNoteConflict(body: unknown): VersionedSnapshot<ClassGroupNoteDraft> | null {
  const current = (body as { current?: ClassGroupNote } | null)?.current;
  return current && typeof current.content === 'string' ? toSnapshot(current) : null;
}

// Note of the open classGroup: title and text with auto save and versions.
// untitledTitle: the backend requires a title; a deleted title saves this one.
// onForbidden: the representative removed the permission to edit notes
// (reload the classGroup).
export function useClassGroupNote(classGroupId: string, noteId: string, untitledTitle: string, onForbidden?: () => void) {
  const load = useCallback(async () => toSnapshot(await getClassGroupNote(classGroupId, noteId)), [classGroupId, noteId]);
  const save = useCallback(
    async (draft: ClassGroupNoteDraft, baseVersion: number) =>
      toSnapshot(
        await saveClassGroupNote(classGroupId, noteId, {
          title: draft.title.trim() || untitledTitle,
          content: draft.content,
          baseVersion,
        }),
      ),
    [classGroupId, noteId, untitledTitle],
  );
  return useVersionedDoc<ClassGroupNoteDraft>({
    key: `${classGroupId}:${noteId}`,
    load,
    save,
    parseConflict: parseNoteConflict,
    onForbidden,
  });
}
