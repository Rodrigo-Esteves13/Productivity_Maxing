import { isWellFormedCsrfToken } from './csrf-token.util';

describe('isWellFormedCsrfToken', () => {
  it('accepts a 64 hex token', () => {
    expect(isWellFormedCsrfToken('a'.repeat(64))).toBe(true);
    expect(isWellFormedCsrfToken('0123456789abcdef'.repeat(4))).toBe(true);
  });

  it('rejects wrong lengths and characters', () => {
    expect(isWellFormedCsrfToken('a'.repeat(63))).toBe(false);
    expect(isWellFormedCsrfToken('a'.repeat(65))).toBe(false);
    expect(isWellFormedCsrfToken('g'.repeat(64))).toBe(false);
    expect(isWellFormedCsrfToken('A'.repeat(64))).toBe(false);
  });

  it('rejects values that are not text', () => {
    expect(isWellFormedCsrfToken(undefined)).toBe(false);
    expect(isWellFormedCsrfToken(null)).toBe(false);
    expect(isWellFormedCsrfToken(12345)).toBe(false);
    expect(isWellFormedCsrfToken('')).toBe(false);
  });
});
