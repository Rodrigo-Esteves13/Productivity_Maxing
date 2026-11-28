import {
  isForeignKeyViolation,
  isNotFound,
  isUniqueViolation,
} from './prisma-errors';

describe('prisma-errors', () => {
  it('recognizes each code', () => {
    expect(isUniqueViolation({ code: 'P2002' })).toBe(true);
    expect(isForeignKeyViolation({ code: 'P2003' })).toBe(true);
    expect(isNotFound({ code: 'P2025' })).toBe(true);
  });

  it('does not confuse codes', () => {
    expect(isUniqueViolation({ code: 'P2025' })).toBe(false);
    expect(isNotFound({ code: 'P2002' })).toBe(false);
  });

  it('ignores values that are not errors', () => {
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isNotFound('P2025')).toBe(false);
    expect(isNotFound({ code: 2025 })).toBe(false);
  });
});
