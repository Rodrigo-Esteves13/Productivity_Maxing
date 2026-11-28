import { describe, expect, it } from 'vitest';
import { adjacentEntries, buildFallbackTitle, fallbackArea, nextClassNumber, shareBadges } from './notebookPage';
import type { Area } from '../types/models';

describe('buildFallbackTitle', () => {
  it('starts with a capital and includes the day', () => {
    const title = buildFallbackTitle('pt-PT', new Date(2026, 2, 5, 12));
    expect(title.charAt(0)).toBe(title.charAt(0).toUpperCase());
    expect(title).toContain('05/03');
  });
});

describe('nextClassNumber', () => {
  it('starts at 1 without numbered classes', () => {
    expect(nextClassNumber([{ entryType: 'NOTE', classNumber: 7 }, { entryType: 'CLASS', classNumber: null }])).toBe(1);
  });
  it('adds 1 to the highest number used in classes', () => {
    expect(nextClassNumber([{ entryType: 'CLASS', classNumber: 4 }, { entryType: 'CLASS', classNumber: 2 }])).toBe(5);
  });
});

describe('fallbackArea', () => {
  const area = (id: string, usedInPeriod?: boolean) => ({ id, usedInPeriod }) as Area;
  it('prefers a course of the period', () => {
    expect(fallbackArea([area('a'), area('b', true)])?.id).toBe('b');
  });
  it('falls back to the first, or null without courses', () => {
    expect(fallbackArea([area('a'), area('b')])?.id).toBe('a');
    expect(fallbackArea([])).toBeNull();
  });
});

describe('adjacentEntries', () => {
  const list = [{ id: 'new' }, { id: 'mid' }, { id: 'old' }];
  it('returns neighbors in list order', () => {
    expect(adjacentEntries(list, 'mid')).toEqual({ selectedIndex: 1, olderEntry: { id: 'old' }, newerEntry: { id: 'new' } });
  });
  it('no neighbors at the ends or without a selection', () => {
    expect(adjacentEntries(list, 'new').newerEntry).toBeNull();
    expect(adjacentEntries(list, 'old').olderEntry).toBeNull();
    expect(adjacentEntries(list, null)).toEqual({ selectedIndex: -1, olderEntry: null, newerEntry: null });
    expect(adjacentEntries(list, 'x').olderEntry).toBeNull();
  });
});

describe('shareBadges', () => {
  it('sums requests and proposals per note', () => {
    const map = shareBadges([{ entryId: 'e', pendingRequests: 2, pendingProposals: 1 }]);
    expect(map.get('e')).toEqual({ waiting: 3 });
  });
});
