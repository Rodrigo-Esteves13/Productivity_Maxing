import { useEffect } from 'react';

// Shared counter: two overlays open at the same time (e.g. enlarged photo
// inside focus mode) only give back the scroll when the last one closes.
let lockCount = 0;
let previousHtmlOverflow = '';
let previousBodyOverflow = '';

// index.css puts overflow-x: hidden on html AND body, so the page scroller is
// <html>, not <body>. Locking only body let the page scroll behind full screen
// overlays.
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const html = document.documentElement;
    const { body } = document;
    if (lockCount === 0) {
      previousHtmlOverflow = html.style.overflow;
      previousBodyOverflow = body.style.overflow;
      html.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
    }
    lockCount += 1;
    return () => {
      lockCount -= 1;
      if (lockCount === 0) {
        html.style.overflow = previousHtmlOverflow;
        body.style.overflow = previousBodyOverflow;
      }
    };
  }, [active]);
}
