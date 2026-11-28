import { useCallback, useRef, useState } from 'react';
import type { Stroke, StrokePoint } from '../types/models';

export interface UseDrawingCanvasResult {
  strokes: Stroke[];
  currentStroke: Stroke | null;
  color: string;
  setColor: (color: string) => void;
  width: number;
  setWidth: (width: number) => void;
  startStroke: (point: StrokePoint) => void;
  extendStroke: (point: StrokePoint) => void;
  endStroke: () => void;
  eraseNear: (point: StrokePoint) => void;
  undo: () => void;
  clear: () => void;
  canUndo: boolean;
  // In bulk, for box selection (paste, move, delete). Indices = position in
  // the strokes list.
  addStrokes: (strokes: Stroke[]) => void;
  removeStrokes: (indices: number[]) => void;
  translateStrokes: (indices: number[], dx: number, dy: number) => void;
}

// Black by default - it is what most people write by hand on real paper
// (see the user request). The canvas has a paper-like background (see
// NotebookCanvas), not the dark Nightshade of the rest of the app, so black
// here is visible from the first stroke, unlike the previous theme.
const DEFAULT_COLOR = '#1C1C1E';
const DEFAULT_WIDTH = 2.5;

// Distance (in the fixed viewBox coordinates, see NotebookCanvas) at which
// the eraser still counts as "touching" a stroke - gives some margin
// instead of requiring a hit exactly on a pixel of the stroke.
const ERASE_RADIUS = 14;

function distance(a: StrokePoint, b: StrokePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function strokeIsNear(stroke: Stroke, point: StrokePoint): boolean {
  return stroke.points.some((p) => distance(p, point) <= ERASE_RADIUS);
}

/**
 * Vector stroke capture for the notebook (see NotebookEntry.drawingStrokes
 * in schema.prisma for the "why" of vector instead of rasterized). This
 * hook only holds state and rules (one stroke at a time, erase by whole
 * stroke, undo) - the <NotebookCanvas> component is what translates
 * pointer events from here into SVG, keeping both single-responsibility.
 */
export function useDrawingCanvas(initialStrokes: Stroke[] = []): UseDrawingCanvasResult {
  const [strokes, setStrokes] = useState<Stroke[]>(initialStrokes);
  const [currentStroke, setCurrentStroke] = useState<Stroke | null>(null);
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  // Kept apart from state (no re-render needed per point added during the
  // stroke) - only the SVG under construction reads this on each frame via
  // currentStroke.
  const activeRef = useRef<Stroke | null>(null);

  const startStroke = useCallback(
    (point: StrokePoint) => {
      const stroke: Stroke = { points: [point], color, width };
      activeRef.current = stroke;
      setCurrentStroke(stroke);
    },
    [color, width],
  );

  const extendStroke = useCallback((point: StrokePoint) => {
    if (!activeRef.current) return;
    activeRef.current = {
      ...activeRef.current,
      points: [...activeRef.current.points, point],
    };
    setCurrentStroke(activeRef.current);
  }, []);

  const endStroke = useCallback(() => {
    // Captures the stroke BEFORE touching the ref. The updater passed to
    // setStrokes only runs after this function finishes (React only invokes it
    // in the commit phase) - if it read activeRef.current directly, it would
    // already get null (set on the next line), because synchronous JS finishes
    // running first. This is exactly what crashed NotebookCanvas with
    // "null has no properties" on mouse release.
    const finishedStroke = activeRef.current;
    activeRef.current = null;
    setCurrentStroke(null);

    if (!finishedStroke || finishedStroke.points.length < 2) return;
    setStrokes((prev) => [...prev, finishedStroke]);
  }, []);

  // Erases the whole stroke that passes near the point, not pixel by pixel -
  // more predictable to use with a mouse than a precision eraser, and much
  // simpler to save/reopen than "holes" inside a vector stroke.
  const eraseNear = useCallback((point: StrokePoint) => {
    setStrokes((prev) => prev.filter((stroke) => !strokeIsNear(stroke, point)));
  }, []);

  const undo = useCallback(() => {
    setStrokes((prev) => prev.slice(0, -1));
  }, []);

  const clear = useCallback(() => {
    setStrokes([]);
    activeRef.current = null;
    setCurrentStroke(null);
  }, []);

  const addStrokes = useCallback((added: Stroke[]) => {
    setStrokes((prev) => [...prev, ...added]);
  }, []);

  const removeStrokes = useCallback((indices: number[]) => {
    const drop = new Set(indices);
    setStrokes((prev) => prev.filter((_, i) => !drop.has(i)));
  }, []);

  const translateStrokes = useCallback((indices: number[], dx: number, dy: number) => {
    const move = new Set(indices);
    setStrokes((prev) =>
      prev.map((stroke, i) =>
        move.has(i) ? { ...stroke, points: stroke.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) } : stroke,
      ),
    );
  }, []);

  return {
    strokes,
    currentStroke,
    color,
    setColor,
    width,
    setWidth,
    startStroke,
    extendStroke,
    endStroke,
    eraseNear,
    undo,
    clear,
    canUndo: strokes.length > 0,
    addStrokes,
    removeStrokes,
    translateStrokes,
  };
}
