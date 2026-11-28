import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IsStringMatrix, isStringMatrix } from './is-string-matrix.validator';

const LIMITS = { maxRows: 3, maxCols: 2, maxCellLength: 5 };

class TableProbe {
  @IsStringMatrix(LIMITS)
  rows: string[][];
}

describe('isStringMatrix', () => {
  it('accepts a text matrix within the limits', () => {
    expect(
      isStringMatrix(
        [
          ['a', 'b'],
          ['', 'c'],
        ],
        LIMITS,
      ),
    ).toBe(true);
  });

  it('accepts a table without rows', () => {
    expect(isStringMatrix([], LIMITS)).toBe(true);
  });

  it('rejects the old format [{ cells: [...] }] (the notebook tables bug)', () => {
    expect(isStringMatrix([{ cells: ['a', 'b'] }], LIMITS)).toBe(false);
  });

  it('rejects values that are not arrays', () => {
    expect(isStringMatrix('abc', LIMITS)).toBe(false);
    expect(isStringMatrix(null, LIMITS)).toBe(false);
    expect(isStringMatrix(undefined, LIMITS)).toBe(false);
  });

  it('rejects cells that are not text', () => {
    expect(isStringMatrix([['a', 1]], LIMITS)).toBe(false);
    expect(isStringMatrix([[null]], LIMITS)).toBe(false);
  });

  it('rejeita linhas a mais, colunas a mais e celulas compridas demais', () => {
    expect(isStringMatrix([['a'], ['a'], ['a'], ['a']], LIMITS)).toBe(false);
    expect(isStringMatrix([['a', 'b', 'c']], LIMITS)).toBe(false);
    expect(isStringMatrix([['abcdef']], LIMITS)).toBe(false);
  });

  it('accepts exactly the limits', () => {
    expect(isStringMatrix([['abcde', 'abcde'], ['a'], ['b']], LIMITS)).toBe(
      true,
    );
  });
});

describe('@IsStringMatrix (decorator)', () => {
  it('validates without errors a payload in the format the frontend sends', async () => {
    const probe = plainToInstance(TableProbe, { rows: [['x', 'y']] });
    expect(await validate(probe)).toHaveLength(0);
  });

  it('returns an error with the limits message for the wrong format', async () => {
    const probe = plainToInstance(TableProbe, { rows: [{ cells: ['x'] }] });
    const errors = await validate(probe);
    expect(errors).toHaveLength(1);
    expect(Object.values(errors[0].constraints ?? {})[0]).toContain(
      'at most 3 rows',
    );
  });
});
