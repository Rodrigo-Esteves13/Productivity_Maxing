import { useCallback, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type { UseDrawingCanvasResult } from './useDrawingCanvas';
import type { UseCanvasShapesResult } from './useCanvasShapes';
import type { UseCanvasLinksResult } from './useCanvasLinks';
import type { UseCanvasTextsResult } from './useCanvasTexts';
import { useCanvasSelection } from './useCanvasSelection';
import { VIEW_WIDTH } from '../components/Notebook/canvas/canvasConstants';
import type { DrawTool } from '../components/Notebook/canvas/canvasConstants';
import type { SvgPoint } from '../components/Notebook/NotebookShapeNode';

interface UseCanvasInteractionParams {
  canvas: UseDrawingCanvasResult;
  shapes: UseCanvasShapesResult;
  links: UseCanvasLinksResult;
  texts: UseCanvasTextsResult;
  tool: DrawTool;
  onToolChange: (tool: DrawTool) => void;
  readOnly: boolean;
  viewHeight: number;
}

// Selection shortcuts (with Ctrl or Cmd), by key.
const SELECTION_SHORTCUTS = ['c', 'v', 'd'] as const;
type SelectionShortcut = (typeof SELECTION_SHORTCUTS)[number];
const isSelectionShortcut = (key: string): key is SelectionShortcut =>
  (SELECTION_SHORTCUTS as readonly string[]).includes(key);

// Everything that is "reacting to mouse/pen/keyboard" on the canvas:
// converting screen coordinates to the viewBox, drawing/erasing strokes,
// deselecting and deleting with Delete. NotebookCanvas only wires these
// handlers to the <svg>.
export function useCanvasInteraction({
  canvas,
  shapes,
  links,
  texts,
  tool,
  onToolChange,
  readOnly,
  viewHeight,
}: UseCanvasInteractionParams) {
  const svgRef = useRef<SVGSVGElement>(null);
  const isDrawingRef = useRef(false);
  const selection = useCanvasSelection({ canvas, shapes, links, texts });

  const toSvgPoint = useCallback(
    (e: ReactPointerEvent<SVGElement>): SvgPoint | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (VIEW_WIDTH / rect.width),
        y: (e.clientY - rect.top) * (viewHeight / rect.height),
      };
    },
    [viewHeight],
  );

  const toStrokePoint = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      const point = toSvgPoint(e);
      if (!point) return null;
      return { ...point, pressure: e.pressure > 0 ? e.pressure : undefined };
    },
    [toSvgPoint],
  );

  const selectedShape = shapes.shapes.find((shape) => shape.id === shapes.selectedId) ?? null;
  const selectedLink = links.links.find((link) => link.id === links.selectedLinkId) ?? null;
  const selectedText = texts.texts.find((item) => item.id === texts.selectedId) ?? null;

  const deleteSelectedShape = () => {
    if (!selectedShape) return;
    links.removeLinksForShape(selectedShape.id);
    shapes.removeShape(selectedShape.id);
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (readOnly) return;
    // Getting here (instead of being stopped by stopPropagation on a shape,
    // link or text) means the click was on empty canvas area - deselects
    // whatever is active and cancels a link being created, if any.
    shapes.selectShape(null);
    links.selectLink(null);
    links.cancelPending();
    texts.selectText(null);

    if (tool === 'select') {
      const point = toSvgPoint(e);
      if (!point) return;
      isDrawingRef.current = true;
      svgRef.current?.setPointerCapture(e.pointerId);
      selection.start(point);
      return;
    }
    selection.clear();

    if (tool === 'text') {
      // Prevents the default browser focus (it went to the <svg>, because it has
      // tabIndex) - we want focus to go to the <input> about to appear, not to
      // the canvas.
      e.preventDefault();
      const point = toSvgPoint(e);
      if (point) texts.addText(point.x, point.y);
      return;
    }

    // In Connect mode, a click on empty area only serves to cancel a half-made
    // link (above) - it must not start drawing a stroke.
    if (links.connectMode) return;
    const point = toStrokePoint(e);
    if (!point) return;
    isDrawingRef.current = true;
    svgRef.current?.setPointerCapture(e.pointerId);
    if (tool === 'eraser') {
      canvas.eraseNear(point);
    } else {
      canvas.startStroke(point);
    }
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (readOnly || !isDrawingRef.current) return;
    if (tool === 'select') {
      const point = toSvgPoint(e);
      if (point) selection.move(point);
      return;
    }
    const point = toStrokePoint(e);
    if (!point) return;
    if (tool === 'eraser') {
      canvas.eraseNear(point);
    } else {
      canvas.extendStroke(point);
    }
  };

  const onPointerUp = () => {
    if (readOnly) return;
    const wasDrawing = isDrawingRef.current;
    isDrawingRef.current = false;
    if (tool === 'select') {
      if (wasDrawing) selection.end();
      return;
    }
    if (wasDrawing && tool !== 'eraser') canvas.endStroke();
  };

  const onPointerDownCapture = (e: ReactPointerEvent<SVGSVGElement>) => {
    // Exception: a click on empty area with the Text tool active will create a
    // new <input> that needs focus so one can type right away - focusing the
    // <svg> here would compete with that.
    if (tool === 'text' && e.target === svgRef.current) return;
    // preventScroll: without this, the browser tries to bring the whole <svg>
    // (which may be much taller than the screen) into view whenever it gains
    // focus - it caused an unexpected scroll down.
    svgRef.current?.focus({ preventScroll: true });
  };

  // Delete/Backspace deletes whatever is selected - only active when the
  // <svg> has focus, so it never interferes with typing in an input
  // elsewhere on the page.
  const runShortcut: Record<SelectionShortcut, () => void> = {
    c: selection.copy,
    v: () => {
      selection.paste();
      onToolChange('select');
    },
    d: selection.duplicate,
  };

  const onKeyDown = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    if (readOnly) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && isSelectionShortcut(key)) {
      // Ctrl+D in the browser is "add bookmark".
      e.preventDefault();
      runShortcut[key]();
      return;
    }
    if (e.key === 'Escape') {
      selection.clear();
      return;
    }
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (selection.hasSelection) {
      selection.removeSelected();
    } else if (selectedShape) {
      deleteSelectedShape();
    } else if (selectedLink) {
      links.removeLink(selectedLink.id);
    } else if (texts.selectedId) {
      texts.removeText(texts.selectedId);
    }
  };

  return {
    svgRef,
    toSvgPoint,
    selectedShape,
    selectedLink,
    selectedText,
    deleteSelectedShape,
    selection,
    svgHandlers: { onPointerDownCapture, onPointerDown, onPointerMove, onPointerUp, onPointerLeave: onPointerUp, onKeyDown },
  };
}
