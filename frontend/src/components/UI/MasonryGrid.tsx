import { Children, Suspense, isValidElement, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useColumnCount } from '../../hooks/useColumnCount';
import { layoutTwoColumns, resetToFlow } from '../../lib/masonryLayout';

interface MasonryGridProps {
  children: ReactNode;
  className?: string;
  // Stretches the last card of each column to the bottom (default). Turn
  // off on form pages, where a stretched card is just empty space.
  stretchLast?: boolean;
}

export default function MasonryGrid({ children, className = '', stretchLast = true }: MasonryGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const columnCount = useColumnCount();
  const items = Children.toArray(children);

  const layout = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    if (columnCount === 2) layoutTwoColumns(container, stretchLast);
    else resetToFlow(container);
  }, [columnCount, stretchLast]);

  // Synchronous before paint: no frame with all the cards stacked.
  useLayoutEffect(() => {
    layout();
  }, [layout, items.length]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver(() => schedule());

    // Observes each wrapper and the card inside it. Cards are lazy: on the
    // first render the wrapper is still empty (Suspense), so the card only
    // exists later and has to be observed then. Without this, the last card
    // of each column (with fixed height) did not see its own content grow and
    // got clipped. A repeated observe() on the same element does nothing.
    const observeItems = () => {
      for (const item of Array.from(container.children)) {
        resizeObserver.observe(item);
        if (item.firstElementChild) resizeObserver.observe(item.firstElementChild);
      }
    };

    // rAF batches several notifications into a single calculation per frame.
    const schedule = () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = requestAnimationFrame(() => {
        observeItems();
        layout();
      });
    };

    resizeObserver.observe(container);
    observeItems();

    // Cards that load data, appear or disappear change the DOM inside the
    // wrapper without changing its size (because the last one is stretched):
    // the MutationObserver catches those cases. characterData catches text
    // that changes in the same node (switching language).
    const mutationObserver = new MutationObserver(schedule);
    mutationObserver.observe(container, { childList: true, subtree: true, characterData: true });

    // System fonts (CJK especially) may arrive after the first paint and
    // change the text height without touching the DOM.
    // (jsdom in tests does not have document.fonts.)
    const fonts: FontFaceSet | undefined = document.fonts;
    fonts?.addEventListener('loadingdone', schedule);

    return () => {
      cancelAnimationFrame(frameRef.current);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      fonts?.removeEventListener('loadingdone', schedule);
    };
  }, [layout, items.length]);

  return (
    <div ref={containerRef} className={`flex flex-col gap-4 ${className}`}>
      {items.map((item, index) => (
        // [&>*]:flex-1 makes the card fill the wrapper when it is stretched;
        // [&>*]:mb-0 cancels each card's own margins (there is already the gap).
        // empty:hidden hides the wrapper of a card that renders null, so as not
        // to leave a hole or gap.
        <div
          key={isValidElement(item) && item.key !== null ? item.key : index}
          className="flex flex-col empty:hidden [&>*]:flex-1 [&>*]:mb-0"
        >
          <Suspense fallback={null}>{item}</Suspense>
        </div>
      ))}
    </div>
  );
}
