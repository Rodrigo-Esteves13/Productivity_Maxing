import { filterByQuery } from './listFilter';

export const ALL_AREAS = 'all';

interface FilterableTask {
  title: string;
  areaId: string;
}

/** Tasks matching the search (title or Area name) and the chosen Area. */
export function filterPackTasks<T extends FilterableTask>(
  tasks: readonly T[],
  query: string,
  areaId: string,
  areaName: (task: T) => string | undefined,
): T[] {
  const inArea = areaId === ALL_AREAS ? tasks.slice() : tasks.filter((task) => task.areaId === areaId);
  return filterByQuery(inArea, query, (task) => [task.title, areaName(task)]);
}
