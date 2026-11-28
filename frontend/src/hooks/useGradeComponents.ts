import { useCallback, useEffect, useState } from 'react';
import type { GradeComponent, GradeComponentInput } from '../types/models';
import {
  addGradeEntry,
  createGradeComponent,
  deleteGradeComponent,
  getGradeComponents,
  removeGradeEntry,
  updateGradeComponent,
  updateGradeEntry,
  type GradeEntryInput,
} from '../api/gradeComponentsService';
import { useI18n } from '../i18n/useI18n';
import { useUndoableDelete } from './useUndoableDelete';

// Grade components of ONE course in a specific period. Write functions throw
// the error (the panel shows the server message) and, when they succeed,
// replace the component with the returned version (already with the
// aggregated grade recalculated).
export function useGradeComponents(areaId: string, periodId: string | null) {
  const { t } = useI18n();
  const offerUndoDelete = useUndoableDelete();
  const [components, setComponents] = useState<GradeComponent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!periodId) {
      setComponents([]);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    setError('');
    getGradeComponents({ areaId, periodId })
      .then((data) => {
        if (!cancelled) setComponents(data);
      })
      .catch(() => {
        if (!cancelled) setError(t('grades.loadError'));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t changes with the language, must not redo the request
  }, [areaId, periodId]);

  const replace = useCallback((next: GradeComponent) => {
    setComponents((prev) => prev.map((c) => (c.id === next.id ? next : c)));
  }, []);

  const create = useCallback(
    async (input: GradeComponentInput) => {
      if (!periodId) return;
      const created = await createGradeComponent({ ...input, areaId, periodId });
      setComponents((prev) => [...prev, created]);
    },
    [areaId, periodId],
  );

  const update = useCallback(
    async (id: string, changes: Partial<GradeComponentInput>) => {
      replace(await updateGradeComponent(id, changes));
    },
    [replace],
  );

  const remove = useCallback(async (id: string) => {
    await deleteGradeComponent(id);
    setComponents((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const addEntry = useCallback(
    async (componentId: string, input: GradeEntryInput) => {
      replace(await addGradeEntry(componentId, input));
    },
    [replace],
  );

  const editEntry = useCallback(
    async (componentId: string, entryId: string, changes: Partial<GradeEntryInput>) => {
      replace(await updateGradeEntry(componentId, entryId, changes));
    },
    [replace],
  );

  const removeEntry = useCallback(
    async (componentId: string, entryId: string) => {
      const entry = components.find((c) => c.id === componentId)?.entries?.find((e) => e.id === entryId);
      replace(await removeGradeEntry(componentId, entryId));
      if (!entry) return;
      offerUndoDelete({
        message: t('undoDelete.gradeEntry'),
        restore: () =>
          addGradeEntry(componentId, {
            grade: entry.grade,
            ...(entry.label ? { label: entry.label } : {}),
            ...(entry.date ? { date: entry.date.slice(0, 10) } : {}),
          }),
        onRestored: replace,
      });
    },
    [components, replace, offerUndoDelete, t],
  );

  return { components, isLoading, error, create, update, remove, addEntry, editEntry, removeEntry };
}
