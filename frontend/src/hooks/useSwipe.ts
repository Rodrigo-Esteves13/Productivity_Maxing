import { useCallback, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent } from 'react';

// Distance (px) beyond which lifting the finger fires the action.
export const SWIPE_TRIGGER_PX = 80;
// The card never moves further than this, however far you drag.
const SWIPE_MAX_PX = 120;
// Minimum movement before deciding whether the gesture is horizontal (swipe)
// or vertical (page scroll, which stays with the browser).
const AXIS_LOCK_PX = 10;

interface SwipeOptions {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
}

interface Gesture {
  pointerId: number;
  startX: number;
  startY: number;
  axis: 'x' | 'y' | null;
}

// Horizontal swipe only with a finger (pointerType touch): mouse and pen stay
// as they were. The element needs `touch-action: pan-y` (touch-pan-y)
// so the browser keeps scrolling vertically and leaves horizontal
// to this code. A direction with no action does not move.
export function useSwipe({ onSwipeLeft, onSwipeRight }: SwipeOptions) {
  const [offset, setOffset] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  // After a swipe the browser may still fire a click on the card
  // (which opened the detail); this flag swallows that click.
  const justSwiped = useRef(false);

  const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'touch') return;
    gesture.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, axis: null };
    justSwiped.current = false;
  }, []);

  const onPointerMove = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const current = gesture.current;
      if (!current || current.pointerId !== e.pointerId) return;
      const dx = e.clientX - current.startX;
      const dy = e.clientY - current.startY;
      if (current.axis === null) {
        if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
        current.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (current.axis === 'x') {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Pointer already ended: the gesture continues without capture.
          }
        }
      }
      if (current.axis !== 'x') return;
      const allowed = dx > 0 ? Boolean(onSwipeRight) : Boolean(onSwipeLeft);
      setOffset(allowed ? Math.max(-SWIPE_MAX_PX, Math.min(SWIPE_MAX_PX, dx)) : 0);
    },
    [onSwipeLeft, onSwipeRight],
  );

  const onPointerUp = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      const current = gesture.current;
      gesture.current = null;
      setOffset(0);
      if (!current || current.axis !== 'x') return;
      justSwiped.current = true;
      const dx = e.clientX - current.startX;
      if (dx >= SWIPE_TRIGGER_PX) onSwipeRight?.();
      else if (dx <= -SWIPE_TRIGGER_PX) onSwipeLeft?.();
    },
    [onSwipeLeft, onSwipeRight],
  );

  const onPointerCancel = useCallback(() => {
    gesture.current = null;
    setOffset(0);
  }, []);

  const onClickCapture = useCallback((e: MouseEvent<HTMLElement>) => {
    if (!justSwiped.current) return;
    justSwiped.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  return {
    offset,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture },
  };
}
