import { Suspense } from 'react';
import { useAuth } from '../../context/useAuth';
import { useActiveStudySession } from '../../context/useActiveStudySession';
import { useAmbientSound } from '../../context/useAmbientSound';
import { lazyWithPreload } from '../../lib/lazyWithPreload';
import AmbientMiniControl from './focus/AmbientMiniControl';

const GlobalStudyTimer = lazyWithPreload(() => import('./GlobalStudyTimer'));

// The global timer and the warnings (inactivity, end of block, break, focus to
// rate) only exist with a session, a break or a session just
// stopped. Without any of that, their JS is not even downloaded.
export default function GlobalStudyTimerHost() {
  const { isAuthenticated } = useAuth();
  const { activeSession, restBreak, justStopped } = useActiveStudySession();
  const { isPlaying } = useAmbientSound();
  if (!isAuthenticated) return null;
  const showTimer = Boolean(activeSession || restBreak || justStopped);
  if (!showTimer && !isPlaying) return null;
  return (
    <>
      {showTimer && (
        <Suspense fallback={null}>
          <GlobalStudyTimer />
        </Suspense>
      )}
      {/* Without an active session the timer pill does not exist: background sound that
          keeps playing gets its own pill, so it can be stopped. */}
      {!activeSession && isPlaying && (
        <div className="print-hide fixed bottom-6 left-6 z-40 flex items-center rounded-full border border-violet-500/60 bg-neutral-900/95 p-2 shadow-lg">
          <AmbientMiniControl />
        </div>
      )}
    </>
  );
}
