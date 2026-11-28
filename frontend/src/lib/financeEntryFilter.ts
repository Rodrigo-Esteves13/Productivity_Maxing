import type { FinanceOccurrence } from '../api/financeService';
import { matchesQuery } from './listFilter';

// Filter of the month transaction list: free text, category and account.
// Pure, stateless (the UI keeps the values).

/** Filter value that restricts nothing. */
export const FINANCE_FILTER_ALL = '';

export interface FinanceEntryFilter {
  query: string;
  category: string;
  accountId: string;
}

export const EMPTY_FINANCE_ENTRY_FILTER: FinanceEntryFilter = {
  query: '',
  category: FINANCE_FILTER_ALL,
  accountId: FINANCE_FILTER_ALL,
};

/** true when some criterion is active. */
export function isFilteringEntries(filter: FinanceEntryFilter): boolean {
  return filter.query.trim() !== '' || filter.category !== FINANCE_FILTER_ALL || filter.accountId !== FINANCE_FILTER_ALL;
}

/**
 * Filters the occurrences. `categoryLabel` and `accountName` give the text the
 * person sees (translated), so the search can find it.
 */
export function filterOccurrences(
  occurrences: readonly FinanceOccurrence[],
  filter: FinanceEntryFilter,
  categoryLabel: (category: string) => string,
  accountName: (accountId: string | null) => string | undefined,
): FinanceOccurrence[] {
  return occurrences.filter((occ) => {
    if (filter.category !== FINANCE_FILTER_ALL && occ.category !== filter.category) return false;
    if (filter.accountId !== FINANCE_FILTER_ALL && occ.accountId !== filter.accountId) return false;
    return matchesQuery(filter.query, [categoryLabel(occ.category), occ.note, accountName(occ.accountId)]);
  });
}

/** Distinct categories of the occurrences, in order of appearance. */
export function distinctCategories(occurrences: readonly FinanceOccurrence[]): string[] {
  return [...new Set(occurrences.map((occ) => occ.category))];
}
