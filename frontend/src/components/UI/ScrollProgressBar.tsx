import { useEffect, useRef } from 'react';

// No React state: each scroll only schedules ONE frame (rAF) that writes
// transform: scaleX() directly on the element. Before it was a setState
// per event and a `width` transition (relayout on every scroll frame);
// scaleX stays only on the compositor and the rest of the tree never
// re-renders.
export default function ScrollProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const paint = () => {
      frame = 0;
      const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
      const scrollable = scrollHeight - clientHeight;
      const ratio = scrollable > 0 ? Math.min(1, scrollTop / scrollable) : 0;
      if (barRef.current) barRef.current.style.transform = `scaleX(${ratio})`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };

    paint();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <div
      ref={barRef}
      // Without the scale-x-0 class: in Tailwind 4 it uses the `scale`
      // property, which added to the transform written above and left the bar
      // always at zero.
      className="print-hide fixed top-0 left-0 h-0.5 w-full origin-left bg-violet-500 z-[60] will-change-transform"
      style={{ transform: 'scaleX(0)' }}
      aria-hidden="true"
    />
  );
}
