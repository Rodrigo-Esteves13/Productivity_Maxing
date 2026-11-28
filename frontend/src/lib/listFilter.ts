import { foldText } from './textSearch';

// Free text list filter, ignoring case and accents.
// Several words in the search must all appear (in any field).

export function splitQuery(query: string): string[] {
  return foldText(query).split(/\s+/).filter(Boolean);
}

/** true if all search words appear in some of the fields. */
export function matchesQuery(query: string, fields: ReadonlyArray<string | null | undefined>): boolean {
  const words = splitQuery(query);
  if (words.length === 0) return true;
  const haystack = fields.map((field) => (field ? foldText(field) : '')).join(' ');
  return words.every((word) => haystack.includes(word));
}

/** Filters `items` by the text returned by `getFields`. An empty search returns the original list. */
export function filterByQuery<T>(
  items: readonly T[],
  query: string,
  getFields: (item: T) => ReadonlyArray<string | null | undefined>,
): T[] {
  if (splitQuery(query).length === 0) return items.slice();
  return items.filter((item) => matchesQuery(query, getFields(item)));
}
