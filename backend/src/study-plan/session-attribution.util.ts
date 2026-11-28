// Which task each study session belongs to. Pure function (no DB), used
// by the grade predictions, the focus effect and the dot chart,
// so all three see exactly the same study.
//
// - Session linked to a task: belongs to that task (whenever it happens).
// - Course-only session (no task): counts toward the NEXT deadline of that
//   course, if it falls within the following AREA_SESSION_WINDOW_DAYS days. It is the case
//   of someone who studies "Redes" in general in the week before the Redes test.
// - Session with no task and no course: unknown purpose, does not count.
import { MS_PER_DAY } from '../common/time.constants';

export const AREA_SESSION_WINDOW_DAYS = 14;

export interface AttributionTask {
  id: string;
  areaId: string;
  // Deadline. Day-only tasks come at UTC midnight: the day itself counts.
  date: Date;
}

export interface AttributableSession {
  taskId: string | null;
  areaId: string | null;
  startedAt: Date;
  endedAt: Date | null;
}

const deadlineEnd = (task: AttributionTask) => task.date.getTime() + MS_PER_DAY;

export function attributeSessions<S extends AttributableSession>(
  tasks: AttributionTask[],
  sessions: S[],
): Map<string, S[]> {
  const taskIds = new Set(tasks.map((task) => task.id));
  const tasksByArea = new Map<string, AttributionTask[]>();
  for (const task of tasks) {
    const list = tasksByArea.get(task.areaId) ?? [];
    list.push(task);
    tasksByArea.set(task.areaId, list);
  }
  for (const list of tasksByArea.values()) {
    list.sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  const windowMs = AREA_SESSION_WINDOW_DAYS * MS_PER_DAY;
  const result = new Map<string, S[]>();
  const add = (taskId: string, session: S) => {
    const list = result.get(taskId) ?? [];
    list.push(session);
    result.set(taskId, list);
  };

  for (const session of sessions) {
    if (!session.endedAt) continue;
    if (session.taskId) {
      // Linked to another task (outside the list): belongs to that one, not reassigned.
      if (taskIds.has(session.taskId)) add(session.taskId, session);
      continue;
    }
    if (!session.areaId) continue;
    const at = session.startedAt.getTime();
    const next = tasksByArea
      .get(session.areaId)
      ?.find((task) => deadlineEnd(task) >= at);
    if (next && deadlineEnd(next) - at <= windowMs) add(next.id, session);
  }
  return result;
}
