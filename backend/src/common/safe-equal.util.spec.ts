import { safeEqual } from './safe-equal.util';

describe('safeEqual', () => {
  it('returns true for equal strings', () => {
    expect(safeEqual('abc123', 'abc123')).toBe(true);
  });

  it('returns false for different strings of the same length', () => {
    expect(safeEqual('abc123', 'abc124')).toBe(false);
  });

  it('returns false, without throwing, when lengths differ', () => {
    expect(safeEqual('abc', 'abcdef')).toBe(false);
    expect(safeEqual('abcdef', 'abc')).toBe(false);
  });

  it('trata strings vazias', () => {
    expect(safeEqual('', '')).toBe(true);
    expect(safeEqual('', 'a')).toBe(false);
  });

  it('compares bytes and not characters (multibyte)', () => {
    expect(safeEqual('ação', 'ação')).toBe(true);
    expect(safeEqual('ação', 'acao')).toBe(false);
  });
});
