import { useDeferredValue, useMemo, useState } from 'react';
import { filterByQuery } from '../lib/listFilter';

// Search state for a local list: the field value updates immediately, the
// filter runs with the deferred value (does not stall typing on large lists).
export function useListSearch<T>(
  items: readonly T[],
  getFields: (item: T) => ReadonlyArray<string | null | undefined>,
) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(
    () => filterByQuery(items, deferredQuery, getFields),
    // getFields is normally an inline function: only the data and the search decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, deferredQuery],
  );
  return {
    query,
    setQuery,
    filtered,
    isFiltering: deferredQuery.trim().length > 0,
    clear: () => setQuery(''),
  };
}
