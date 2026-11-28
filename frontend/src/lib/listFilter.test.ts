import { describe, expect, it } from 'vitest';
import { filterByQuery, matchesQuery, splitQuery } from './listFilter';

describe('listFilter', () => {
  it('splitQuery dobra acentos e separa palavras', () => {
    expect(splitQuery('  Revisão   SO ')).toEqual(['revisao', 'so']);
    expect(splitQuery('   ')).toEqual([]);
  });

  it('matchesQuery requires all words, in any field', () => {
    expect(matchesQuery('rev sis', ['Revisão', 'Sistemas Operativos'])).toBe(true);
    expect(matchesQuery('rev xx', ['Revisão', 'Sistemas Operativos'])).toBe(false);
  });

  it('matchesQuery ignores empty fields and accepts an empty search', () => {
    expect(matchesQuery('', [null, undefined])).toBe(true);
    expect(matchesQuery('a', [null, undefined])).toBe(false);
  });

  it('filterByQuery returns a copy when the search is empty', () => {
    const items = [{ t: 'a' }, { t: 'b' }];
    const out = filterByQuery(items, '', (i) => [i.t]);
    expect(out).toEqual(items);
    expect(out).not.toBe(items);
  });

  it('filterByQuery filters by text', () => {
    const items = [{ t: 'Cálculo' }, { t: 'Física' }];
    expect(filterByQuery(items, 'calc', (i) => [i.t])).toEqual([{ t: 'Cálculo' }]);
  });
});
