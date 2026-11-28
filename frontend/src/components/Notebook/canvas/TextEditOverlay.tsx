import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { DEFAULT_TEXT_COLOR, DEFAULT_TEXT_FONT_SIZE } from '../../../hooks/useCanvasTexts';
import { VIEW_WIDTH } from './canvasConstants';
import { useI18n } from '../../../i18n/useI18n';

const OVERLAY_WIDTH = 220;

interface TextEditOverlayProps {
  item: { x: number; y: number; text: string; fontSize?: number; color?: string };
  svgRef: RefObject<SVGSVGElement | null>;
  onChangeText: (text: string) => void;
  onCommit: () => void;
}

// A normal HTML <input> positioned over the <svg> via CSS, not an
// <input> inside <foreignObject>. That approach was not showing at
// all in some browsers, a plain overlay is much more predictable.
// Follows the fixed viewBox coordinates through the same scale factor
// that toSvgPoint uses in reverse. The chosen size/color are reflected
// live here, so what you see while typing already matches what
// remains after saving.
export default function TextEditOverlay({ item, svgRef, onChangeText, onCommit }: TextEditOverlayProps) {
  // Outside React Compiler: measures the <svg> (svgRef) during render to
  // position the box, and that cannot be memoized.
  'use no memo';
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const rect = svgRef.current?.getBoundingClientRect();
  const scale = rect ? rect.width / VIEW_WIDTH : 1;
  const fontSize = item.fontSize ?? DEFAULT_TEXT_FONT_SIZE;
  const color = item.color ?? DEFAULT_TEXT_COLOR;

  // useEffect always runs after the <input> is mounted in the DOM, unlike
  // autoFocus, whose exact timing can race with the browser default
  // focus on the <svg> (tabIndex). That race made the
  // box fail now and then. preventScroll: the <input> sits over a
  // point of the svg that may be outside the current view.
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <input
      ref={inputRef}
      value={item.text}
      onChange={(e) => onChangeText(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => {
        // Does not let Delete/Backspace/Escape typed here
        // reach the canvas keyboard handler (which would delete the
        // selected shape/link). Here they only serve to edit text.
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.currentTarget.blur();
        }
      }}
      placeholder={t('ui.type2')}
      style={{
        position: 'absolute',
        left: item.x * scale,
        top: item.y * scale,
        width: OVERLAY_WIDTH * scale,
        fontSize: fontSize * scale,
        color,
        lineHeight: 1.3,
      }}
      className="rounded border border-violet-500 bg-white/95 px-1.5 py-1 outline-none"
    />
  );
}
