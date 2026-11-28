import {
  componentsToGradedItems,
  computeComponentGrade,
} from './grade-component.util';

describe('computeComponentGrade', () => {
  it('returns null with no entries', () => {
    expect(computeComponentGrade([], 'AVERAGE')).toBeNull();
  });

  it('AVERAGE averages all of them', () => {
    expect(computeComponentGrade([10, 14, 18], 'AVERAGE')).toBe(14);
  });

  it('BEST_OF counts only the N best', () => {
    expect(computeComponentGrade([8, 12, 16, 18], 'BEST_OF', 2)).toBe(17);
  });

  it('BEST_OF with N greater than the entries uses all of them', () => {
    expect(computeComponentGrade([10, 20], 'BEST_OF', 5)).toBe(15);
  });

  it('BEST_OF without N uses all of them', () => {
    expect(computeComponentGrade([10, 20], 'BEST_OF', null)).toBe(15);
  });

  it('DROP_LOWEST ignores the worst', () => {
    expect(computeComponentGrade([4, 14, 16], 'DROP_LOWEST')).toBe(15);
  });

  it('DROP_LOWEST with a single entry keeps it', () => {
    expect(computeComponentGrade([12], 'DROP_LOWEST')).toBe(12);
  });

  it('ignores non-finite values', () => {
    expect(computeComponentGrade([10, Number.NaN, 20], 'AVERAGE')).toBe(15);
  });
});

describe('componentsToGradedItems', () => {
  it('converts and skips components without grades', () => {
    const items = componentsToGradedItems([
      {
        areaId: 'a1',
        periodId: 'p1',
        weightPercentage: 15,
        aggregation: 'AVERAGE',
        bestOfCount: null,
        entries: [{ grade: 12 }, { grade: 16 }],
      },
      {
        areaId: 'a1',
        periodId: 'p1',
        weightPercentage: 10,
        aggregation: 'AVERAGE',
        bestOfCount: null,
        entries: [],
      },
    ]);
    expect(items).toEqual([
      { areaId: 'a1', periodId: 'p1', realGrade: 14, weightPercentage: 15 },
    ]);
  });
});
