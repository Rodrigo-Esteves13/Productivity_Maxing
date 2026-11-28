import type { ReactNode } from 'react';
import { SWIPE_TRIGGER_PX, useSwipe } from '../../hooks/useSwipe';

interface SwipeableRowProps {
  children: ReactNode;
  // Swipe right / left (only on mobile, see useSwipe).
  onSwipeRight?: () => void;
  onSwipeLeft?: () => void;
  // What appears underneath while swiping (icon + short text).
  rightHint?: ReactNode;
  leftHint?: ReactNode;
  className?: string;
}

// Wraps a card to give it swipe with the actions revealed underneath.
// Without any action it behaves like a normal div. The actions must also
// exist somewhere else (button, menu): the swipe is only a shortcut.
export default function SwipeableRow({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightHint,
  leftHint,
  className = '',
}: SwipeableRowProps) {
  const { offset, handlers } = useSwipe({ onSwipeLeft, onSwipeRight });
  const armed = Math.abs(offset) >= SWIPE_TRIGGER_PX;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {offset !== 0 && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 flex items-center px-4 text-sm font-semibold transition-colors ${
            offset > 0 ? 'justify-start' : 'justify-end'
          } ${armed ? 'bg-violet-700 text-white' : 'bg-violet-950 text-violet-300'}`}
        >
          <span className="flex items-center gap-2">{offset > 0 ? rightHint : leftHint}</span>
        </div>
      )}
      <div
        {...handlers}
        style={offset !== 0 ? { transform: `translateX(${offset}px)` } : undefined}
        className={`relative h-full touch-pan-y ${
          offset === 0 ? 'transition-transform duration-[var(--duration-fast)] ease-smooth-out motion-reduce:transition-none' : 'bg-neutral-950'
        }`}
      >
        {children}
      </div>
    </div>
  );
}
