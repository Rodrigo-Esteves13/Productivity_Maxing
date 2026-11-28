import { timingSafeEqual } from 'crypto';

/**
 * Compares two strings in constant time. timingSafeEqual throws when the
 * buffers have different lengths: in that case it compares `a` with itself
 * (to keep the execution time similar) and returns false.
 */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);

  if (bufA.length !== bufB.length) {
    timingSafeEqual(bufA, bufA);
    return false;
  }

  return timingSafeEqual(bufA, bufB);
}
