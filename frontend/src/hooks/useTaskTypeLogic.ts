import type { TaskTypeOption, AcademicTaskTypeOption } from '../types/models';
import { ACADEMIC_TASK_TYPE_KEY } from '../lib/constants';

interface AreaOption {
  id: string;
  name: string;
  defaultTaskType: string | null;
}

interface UseTaskTypeLogicOptions {
  type: string;
  areaId: string;
  areas: AreaOption[];
  taskTypes: TaskTypeOption[];
  academicTaskTypes: AcademicTaskTypeOption[];
}

export interface UseTaskTypeLogicResult {
  isAcademic: boolean;
  availableAcademicTypes: AcademicTaskTypeOption[];
  selectedArea: AreaOption | undefined;
  isTypeLockedByArea: boolean;
  filteredAreas: AreaOption[];
}

/**
 * Derives the type/area state of TaskForm:
 * - The "academic" type is identified by the stable key, not by the label
 *   (the label can be edited by the admin, the key cannot).
 * - If the chosen Area has an associated Type (e.g. "CDR" -> Académico),
 *   the Type stops being a manual choice, it gets filled in and locked.
 *   Areas without an associated Type (e.g. a hobby) still ask for the Type by hand.
 * - filteredAreas: when a Type is already chosen, the list of Areas
 *   shown only includes Areas associated with that Type, plus the Areas without
 *   a fixed Type (hobbies), so academic Areas do not show up when the
 *   chosen Type is, for example, "Evento".
 */
export function useTaskTypeLogic({
  type,
  areaId,
  areas,
  taskTypes,
  academicTaskTypes,
}: UseTaskTypeLogicOptions): UseTaskTypeLogicResult {
  const selectedTaskType = taskTypes.find((t) => t.key === type);
  const isAcademic = selectedTaskType?.key === ACADEMIC_TASK_TYPE_KEY;
  const availableAcademicTypes = academicTaskTypes.filter((a) => a.taskTypeKey === type);

  const selectedArea = areas.find((a) => a.id === areaId);
  const isTypeLockedByArea = Boolean(selectedArea?.defaultTaskType);

  // The already selected Area always stays in the list, even if it no longer
  // matches the current Type. Without this, manually unlocking the Type
  // (see DifficultyTypeFields "Change") made the chosen Area vanish
  // from the <select> mid-edit, which looks like a bug even though it is just
  // the filter doing its job.
  const filteredAreas = type
    ? areas.filter(
        (a) => !a.defaultTaskType || a.defaultTaskType === type || a.id === areaId,
      )
    : areas;

  return { isAcademic, availableAcademicTypes, selectedArea, isTypeLockedByArea, filteredAreas };
}
