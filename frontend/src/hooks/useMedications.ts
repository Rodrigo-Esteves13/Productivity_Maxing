import { useCallback, useEffect, useRef, useState } from 'react';
import {
  acceptMedicationDisclaimer,
  createMedication,
  createMedicationIntake,
  deleteMedication,
  deleteMedicationIntake,
  getMedicationDay,
  getMedicationDisclaimer,
  getMedicationIntakes,
  getMedications,
  restoreMedicationIntake,
  setMedicationDose,
  updateMedication,
  updateMedicationIntake,
  type MedicationIntakeChanges,
} from '../api/wellbeingService';
import { toDateKey } from '../lib/dateKey';
import {
  ALL_MEDICATION_PARTS,
  MEDICATION_DATA_PARTS,
  MEDICATION_RELOAD,
  mergeParts,
  type MedicationPart,
} from '../lib/medicationReload';
import { intakeWindows, MAX_INTAKE_HISTORY_DAYS } from '../lib/intakeWindows';
import { useLisbonToday } from './useLisbonToday';
import { MS_PER_DAY } from '../lib/timeConstants';
import type {
  Medication,
  MedicationDaySlot,
  MedicationDisclaimerStatus,
  MedicationInput,
  MedicationIntake,
  MedicationIntakeInput,
} from '../types/models';

// "As needed" intakes shown on the card: the last 7 days; "see more" widens
// by 30 days at a time up to a year (one request per window, see
// intakeWindows).
const RECENT_INTAKE_DAYS = 7;
const INTAKE_DAYS_STEP = 30;
// Same as the backend MAX_INTAKE_PAST_DAYS: how many days back a forgotten
// intake can be marked.
export const MAX_DOSE_PAST_DAYS = 30;

// User medications, checklist of today's intakes, recent "as needed" intakes
// and the state of the legal notice.
export function useMedications() {
  // Lisbon day (the backend one), updated at midnight and on returning to the
  // app. When it changes, `load` changes and the effect below loads again
  // (D-05).
  const today = useLisbonToday();
  // 0 = today, 1 = yesterday... To mark an intake that was left unrecorded.
  const [dayOffset, setDayOffset] = useState(0);
  const dayKey = dayOffset === 0 ? today : toDateKey(new Date(Date.parse(today) - dayOffset * MS_PER_DAY));
  const [medications, setMedications] = useState<Medication[]>([]);
  const [slots, setSlots] = useState<MedicationDaySlot[]>([]);
  const [intakes, setIntakes] = useState<MedicationIntake[]>([]);
  const [disclaimer, setDisclaimer] = useState<MedicationDisclaimerStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  // The save went well but the following reload failed: keeps the data already
  // on screen and warns, instead of replacing the card with an error (U-B20).
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [intakeDays, setIntakeDays] = useState(RECENT_INTAKE_DAYS);
  const [isSaving, setIsSaving] = useState(false);
  // Goes up on each saved change: the other cards (history, correlations) use
  // it as a key to fetch again without a page refresh.
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((n) => n + 1), []);
  const hasDisclaimerRef = useRef(false);
  const staleRef = useRef<MedicationPart[]>([]);

  // Fetches the requested parts and applies them at once; throws if any fails
  // (the caller decides what to show).
  const fetchParts = useCallback(
    async (parts: readonly MedicationPart[]) => {
      const pick = <T,>(part: MedicationPart, fetch: () => Promise<T>) =>
        parts.includes(part) ? fetch() : Promise.resolve(undefined);
      const [list, day, recent, notice] = await Promise.all([
        pick('medications', () => getMedications()),
        pick('day', () => getMedicationDay(dayKey)),
        pick('intakes', async () => {
          const windows = intakeWindows(today, intakeDays);
          // From the most recent window to the oldest: the list ends up in order.
          const pages = await Promise.all(windows.map(({ from, to }) => getMedicationIntakes(from, to)));
          return pages.flat();
        }),
        pick('disclaimer', () => getMedicationDisclaimer()),
      ]);
      if (notice !== undefined) {
        setDisclaimer(notice);
        hasDisclaimerRef.current = true;
      }
      if (list !== undefined) setMedications(list);
      if (day !== undefined) setSlots(day);
      if (recent !== undefined) setIntakes(recent);
      staleRef.current = staleRef.current.filter((part) => !parts.includes(part));
      setError(false);
      if (staleRef.current.length === 0) setRefreshFailed(false);
    },
    [today, dayKey, intakeDays],
  );

  const load = useCallback(
    async (parts: readonly MedicationPart[]) => {
      try {
        await fetchParts(parts);
      } catch {
        setError(true);
      } finally {
        setIsLoading(false);
      }
    },
    [fetchParts],
  );

  // On mount everything is fetched; when the day (or the intake range) changes
  // the legal notice, which already came, is not requested again.
  useEffect(() => {
    void load(hasDisclaimerRef.current ? MEDICATION_DATA_PARTS : ALL_MEDICATION_PARTS);
  }, [load]);

  const reload = useCallback(() => load(ALL_MEDICATION_PARTS), [load]);

  const run = useCallback(
    async (action: () => Promise<unknown>, parts: readonly MedicationPart[]): Promise<boolean> => {
      setIsSaving(true);
      try {
        await action();
      } catch {
        setIsSaving(false);
        return false;
      }
      // The write already worked: if only the reload fails, it is not a save error.
      // Whatever was left to update from a previous time goes along.
      const wanted = mergeParts(parts, staleRef.current);
      try {
        await fetchParts(wanted);
      } catch {
        staleRef.current = wanted;
        setRefreshFailed(true);
      }
      bump();
      setIsSaving(false);
      return true;
    },
    [fetchParts, bump],
  );

  // Optimistic: the check changes right away, rolls back if the request fails.
  const toggleDose = useCallback(
    async (slot: MedicationDaySlot): Promise<boolean> => {
      const flip = (taken: boolean) =>
        setSlots((prev) =>
          prev.map((s) =>
            s.medicationId === slot.medicationId && s.slotMinutes === slot.slotMinutes ? { ...s, taken } : s,
          ),
        );
      flip(!slot.taken);
      try {
        await setMedicationDose(slot.medicationId, { date: dayKey, slotMinutes: slot.slotMinutes, taken: !slot.taken });
        bump();
        return true;
      } catch {
        flip(slot.taken);
        return false;
      }
    },
    [dayKey, bump],
  );

  return {
    version,
    dayOffset,
    dayKey,
    setDayOffset: (offset: number) => setDayOffset(Math.min(MAX_DOSE_PAST_DAYS, Math.max(0, offset))),
    medications,
    slots,
    intakes,
    disclaimer,
    isLoading,
    error,
    refreshFailed,
    isSaving,
    reload,
    // Widens the list of one-off intakes; false when there is nothing more to show.
    canShowMoreIntakes: intakeDays < MAX_INTAKE_HISTORY_DAYS,
    showMoreIntakes: () => setIntakeDays((d) => Math.min(MAX_INTAKE_HISTORY_DAYS, d + INTAKE_DAYS_STEP)),
    intakeDays,
    editIntake: (id: string, changes: MedicationIntakeChanges) =>
      run(() => updateMedicationIntake(id, changes), MEDICATION_RELOAD.intake),
    toggleDose,
    add: (input: MedicationInput) => run(() => createMedication(input), MEDICATION_RELOAD.add),
    update: (id: string, changes: Partial<MedicationInput> & { active?: boolean }) =>
      run(
        () => updateMedication(id, changes),
        changes.name === undefined ? MEDICATION_RELOAD.update : MEDICATION_RELOAD.rename,
      ),
    remove: (id: string) => run(() => deleteMedication(id), MEDICATION_RELOAD.remove),
    logIntake: (input: MedicationIntakeInput) => run(() => createMedicationIntake(input), MEDICATION_RELOAD.intake),
    removeIntake: (id: string) => run(() => deleteMedicationIntake(id), MEDICATION_RELOAD.intake),
    restoreIntake: (intake: MedicationIntake) =>
      run(
        () =>
          restoreMedicationIntake({
            medicationId: intake.medicationId,
            takenAt: intake.takenAt,
            dose: intake.dose ?? undefined,
            note: intake.note ?? undefined,
          }),
        MEDICATION_RELOAD.intake,
      ),
    // Only called after the user ticks both boxes (notice and legal age).
    acceptDisclaimer: (version: number, locale: string) =>
      run(() => acceptMedicationDisclaimer(version, locale), MEDICATION_RELOAD.disclaimer),
  };
}
