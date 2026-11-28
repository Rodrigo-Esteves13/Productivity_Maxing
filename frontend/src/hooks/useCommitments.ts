import { useCallback, useEffect, useState } from 'react';
import {
  createCommitment,
  type CommitmentInput,
  deleteCommitment,
  getCommitments,
  updateCommitment,
} from '../api/commitmentsService';
import {
  copyWeekShifts,
  createWorkShifts,
  deleteWorkShift,
  updateWorkShift,
} from '../api/workShiftsService';
import type {
  CommitmentsOverview,
  CopyWeekInput,
  CopyWeekResult,
  CreateWorkShiftInput,
  UpdateWorkShiftInput,
  WorkShift,
} from '../types/models';
import { getHttpStatus, HTTP_CONFLICT } from '../lib/httpError';
import { translateNow } from '../i18n/translate';
import { useFeedback } from '../context/useFeedback';
import { useUndoableDelete } from './useUndoableDelete';

// Data to recreate a deleted shift. For a location, name, address and
// commute come from the location itself; for a one-off event they go in the
// shift.
function shiftToInput(shift: WorkShift): CreateWorkShiftInput {
  const input: CreateWorkShiftInput = { startMinutes: shift.startMinutes, endMinutes: shift.endMinutes };
  if (shift.dayOfWeek !== null) input.dayOfWeek = shift.dayOfWeek;
  if (shift.date) input.date = shift.date.slice(0, 10);
  if (shift.startsOn) input.startsOn = shift.startsOn.slice(0, 10);
  if (shift.commitmentId) {
    input.commitmentId = shift.commitmentId;
    return input;
  }
  input.bufferMinutes = shift.bufferMinutes;
  if (shift.label) input.label = shift.label;
  if (shift.address) input.address = shift.address;
  if (shift.commuteMode) input.commuteMode = shift.commuteMode;
  return input;
}

const EMPTY: CommitmentsOverview = { commitments: [], ungroupedShifts: [] };

// Any change to locations/shifts changes the study plan, the grid and what
// Google Calendar should have: `onChanged` notifies whoever needs to redo.
export function useCommitments(onChanged: () => void) {
  const { notify } = useFeedback();
  const offerUndoDelete = useUndoableDelete();
  const [overview, setOverview] = useState<CommitmentsOverview>(EMPTY);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [copyResult, setCopyResult] = useState<CopyWeekResult | null>(null);

  const refetch = useCallback(async () => {
    try {
      setOverview(await getCommitments());
    } catch {
      setError(translateNow('hook.couldNotLoadYourCommitments'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  // Runs a write, reloads the list (small lists: simpler and always
  // consistent with the server) and notifies. Returns whether it went well.
  const mutate = useCallback(
    async (action: () => Promise<unknown>, failureMessage: string, silent = false): Promise<boolean> => {
      try {
        setIsSaving(true);
        setError('');
        await action();
        await refetch();
        onChanged();
        if (!silent) notify(translateNow('quickWins.scheduleSaved'), 'success');
        return true;
      } catch (caught) {
        const message = getHttpStatus(caught) === HTTP_CONFLICT ? translateNow('hook.youAlreadyHaveOneWithThat') : failureMessage;
        setError(message);
        // Error via toast (visible even with the form off screen) and on the card.
        notify(message, 'error');
        return false;
      } finally {
        setIsSaving(false);
      }
    },
    [refetch, onChanged, notify],
  );

  return {
    overview,
    isLoading,
    isSaving,
    error,
    copyResult,
    clearCopyResult: () => setCopyResult(null),
    clearError: () => setError(''),
    reload: () => {
      setError('');
      return refetch();
    },
    addCommitment: (input: CommitmentInput) =>
      mutate(() => createCommitment(input), translateNow('hook.couldNotCreateIt')),
    editCommitment: (id: string, changes: Partial<CommitmentInput>) =>
      mutate(() => updateCommitment(id, changes), translateNow('hook.couldNotSaveTheChanges')),
    removeCommitment: (id: string) =>
      mutate(() => deleteCommitment(id), translateNow('hook.couldNotDeleteIt')),
    addShifts: (shifts: CreateWorkShiftInput[]) =>
      mutate(() => createWorkShifts(shifts), translateNow('hook.couldNotSaveTheShiftCheck')),
    editShift: (id: string, changes: UpdateWorkShiftInput) =>
      mutate(() => updateWorkShift(id, changes), translateNow('hook.couldNotSaveTheShiftCheck')),
    copyWeek: (input: CopyWeekInput) =>
      mutate(
        async () => setCopyResult(await copyWeekShifts(input)),
        translateNow('hook.couldNotCopyTheWeekCheck'),
      ),
    removeShift: async (id: string) => {
      const shift = [...overview.commitments.flatMap((c) => c.shifts), ...overview.ungroupedShifts].find((x) => x.id === id);
      const done = await mutate(() => deleteWorkShift(id), translateNow('hook.couldNotDeleteTheShift'), !!shift);
      if (done && shift) {
        offerUndoDelete({
          message: translateNow('undoDelete.shift'),
          restore: () => createWorkShifts([shiftToInput(shift)]),
          onRestored: () => {
            void refetch();
            onChanged();
          },
        });
      }
      return done;
    },
  };
}
