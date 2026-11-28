import type { ReactNode } from 'react';
import { useStudyClock } from '../../../context/useStudyClock';
import { formatElapsed } from '../../../lib/formatDuration';

// The only components that listen to the clock (changes 1x/s). Whoever uses them
// (global timer, Focus widget, focus mode) does not re-render every
// second, nor do the warnings and forms around them.

// Time of the active session: what is left in the block or, without a block, elapsed.
export default function SessionClock({ className }: { className?: string }) {
  const { elapsedSeconds, remainingSeconds } = useStudyClock();
  return <span className={className}>{formatElapsed(remainingSeconds ?? elapsedSeconds)}</span>;
}

// Shows `finished` when the block reached zero, otherwise `running`.
export function BlockFinishedSwitch({ running, finished }: { running: ReactNode; finished: ReactNode }) {
  const { remainingSeconds } = useStudyClock();
  return <>{remainingSeconds === 0 ? finished : running}</>;
}
