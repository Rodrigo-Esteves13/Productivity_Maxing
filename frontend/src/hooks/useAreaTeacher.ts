import { useCallback, useEffect, useState } from 'react';
import { clearAreaTeacher, getAreaTeachers, setAreaTeacher } from '../api/areaTeachersService';

// Teacher name (private note) of a course.
export function useAreaTeacher(areaId: string) {
  const [teacherName, setTeacherName] = useState('');
  // Name coming from the timetable. Saving manually switches it to manual.
  const [autoFromSchedule, setAutoFromSchedule] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAreaTeachers()
      .then((rows) => {
        if (cancelled) return;
        const row = rows.find((item) => item.areaId === areaId);
        setTeacherName(row?.teacherName ?? '');
        setAutoFromSchedule(row?.autoFromSchedule ?? false);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [areaId]);

  // Empty text deletes the note.
  const save = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      setIsSaving(true);
      setError(false);
      try {
        if (trimmed === '') await clearAreaTeacher(areaId);
        else await setAreaTeacher(areaId, trimmed);
        setTeacherName(trimmed);
        setAutoFromSchedule(false);
        return true;
      } catch {
        setError(true);
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [areaId],
  );

  return { teacherName, autoFromSchedule, isLoading, isSaving, error, save };
}
