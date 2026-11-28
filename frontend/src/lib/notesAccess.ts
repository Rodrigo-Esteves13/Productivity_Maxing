import type { IncomingGrantsView } from '../api/socialNotesService';

/**
 * Courses of an access grant that still appear as an option in the picker. A
 * course whose notes all became private (or deleted) leaves the list; if it
 * stayed checked without being visible, it could not be unchecked and the backend refused.
 */
export function selectableGrantAreaIds(areaIds: string[], view: Pick<IncomingGrantsView, 'areas'>): string[] {
  const offered = new Set(view.areas.map((a) => a.areaId));
  return areaIds.filter((id) => offered.has(id));
}
