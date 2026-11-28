import type { Area } from '../types/models';

// The visible courses separated by section, with the totals before the filter.
export function splitAreaSections(all: Area[], visible: Area[]) {
  const officialTotal = all.filter((a) => a.isOfficial).length;
  return {
    official: visible.filter((a) => a.isOfficial),
    personal: visible.filter((a) => !a.isOfficial),
    officialTotal,
    personalTotal: all.length - officialTotal,
  };
}

// State of the "all" / "none" buttons over a set of ids.
export function selectionState(ids: string[], selected: ReadonlySet<string>) {
  return {
    allSelected: ids.every((id) => selected.has(id)),
    anySelected: ids.some((id) => selected.has(id)),
  };
}
