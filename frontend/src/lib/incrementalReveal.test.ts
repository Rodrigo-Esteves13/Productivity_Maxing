import { describe, expect, it } from 'vitest';
import { minVisibleForIndex } from './incrementalReveal';

describe('minVisibleForIndex', () => {
  it('requires nothing without a chosen row', () => {
    expect(minVisibleForIndex(-1, 30)).toBe(0);
  });
  it('rounds up to the block that contains the row', () => {
    expect(minVisibleForIndex(0, 30)).toBe(30);
    expect(minVisibleForIndex(29, 30)).toBe(30);
    expect(minVisibleForIndex(30, 30)).toBe(60);
  });
});
