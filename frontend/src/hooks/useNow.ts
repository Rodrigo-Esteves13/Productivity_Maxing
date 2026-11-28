import { useState } from 'react';
import { MS_PER_MINUTE } from '../lib/timeConstants';
import { useVisibleInterval } from './useVisibleInterval';

// Current time as state, renewed every `intervalMs` (only with the tab
// visible). Use this instead of `new Date()` in render: React Compiler
// memoizes the render and a loose `new Date()` stayed frozen until another
// dependency changed (or forever, if there is none).
export function useNow(intervalMs: number = MS_PER_MINUTE): Date {
  const [now, setNow] = useState(() => new Date());
  useVisibleInterval(() => setNow(new Date()), intervalMs);
  return now;
}
