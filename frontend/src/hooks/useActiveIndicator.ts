import { useLayoutEffect, useRef, useState } from 'react';

export interface IndicatorRect {
  x: number;
  width: number;
}

// Measures the active item (data-active="true") inside the container so
// an absolute indicator slides to it. The container must be `relative`.
// The indicator only appears after the first measurement, so it does not
// animate on page load; from then on it slides between items.
export function useActiveIndicator<T extends HTMLElement>(activeKey: string) {
  const containerRef = useRef<T>(null);
  const [rect, setRect] = useState<IndicatorRect | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const active = container.querySelector<HTMLElement>('[data-active="true"]');
      setRect(active ? { x: active.offsetLeft, width: active.offsetWidth } : null);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeKey]);

  return { containerRef, rect };
}
