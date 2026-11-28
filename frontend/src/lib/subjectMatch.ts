// Links the name of a timetable class (comes from the .ics, written by the university)
// to the name of a course typed by hand. Same rule as the backend
// (notebook.service matchesAreaName): no accents, lowercase, no
// punctuation, and one may contain the other ("Redes III" matches "Redes III - TP").

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function matchesAreaName(subject: string, areaName: string): boolean {
  const a = normalizeName(subject);
  const b = normalizeName(areaName);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}
