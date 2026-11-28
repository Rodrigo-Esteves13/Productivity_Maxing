import { useCallback, useState } from 'react';
import type { CanvasShape, CanvasShapeType } from '../types/models';
import { getShapeDef } from '../components/Notebook/canvasShapeDefs';

export interface UseCanvasShapesResult {
  shapes: CanvasShape[];
  selectedId: string | null;
  selectShape: (id: string | null) => void;
  addShape: (type: CanvasShapeType) => void;
  moveShape: (id: string, x: number, y: number) => void;
  resizeShape: (id: string, width: number, height: number) => void;
  relabelShape: (id: string, label: string) => void;
  removeShape: (id: string) => void;
  clear: () => void;
  addShapes: (shapes: CanvasShape[]) => void;
  removeShapes: (ids: string[]) => void;
  translateShapes: (ids: string[], dx: number, dy: number) => void;
}

// Spreads new shapes instead of always stacking them in the same corner -
// each new shape ends up a bit further down/right than the previous one
// (the same trick any diagram editor uses so "New shape" does not always
// land on top of the last one).
const STAGGER_STEP = 24;
const MAX_STAGGER = 4;

/**
 * State of the canvas shapes (router/switch/firewall/...) - kept apart
 * from useDrawingCanvas (freehand strokes) on purpose: they are two
 * different data models (own position/size vs. points of an immutable
 * stroke), they only share the same <svg>/coordinates in NotebookCanvas.
 */
export function useCanvasShapes(initialShapes: CanvasShape[] = []): UseCanvasShapesResult {
  const [shapes, setShapes] = useState<CanvasShape[]>(initialShapes);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const addShape = useCallback((type: CanvasShapeType) => {
    const def = getShapeDef(type);
    setShapes((prev) => {
      const stagger = Math.min(prev.length, MAX_STAGGER) * STAGGER_STEP;
      const newShape: CanvasShape = {
        id: crypto.randomUUID(),
        type,
        x: 40 + stagger,
        y: 40 + stagger,
        width: def.defaultWidth,
        height: def.defaultHeight,
        label: def.defaultLabel,
      };
      setSelectedId(newShape.id);
      return [...prev, newShape];
    });
  }, []);

  const moveShape = useCallback((id: string, x: number, y: number) => {
    setShapes((prev) => prev.map((shape) => (shape.id === id ? { ...shape, x, y } : shape)));
  }, []);

  const resizeShape = useCallback((id: string, width: number, height: number) => {
    setShapes((prev) =>
      prev.map((shape) =>
        shape.id === id
          ? { ...shape, width: Math.max(20, width), height: Math.max(20, height) }
          : shape,
      ),
    );
  }, []);

  const relabelShape = useCallback((id: string, label: string) => {
    setShapes((prev) => prev.map((shape) => (shape.id === id ? { ...shape, label } : shape)));
  }, []);

  const removeShape = useCallback((id: string) => {
    setShapes((prev) => prev.filter((shape) => shape.id !== id));
    setSelectedId((current) => (current === id ? null : current));
  }, []);

  const clear = useCallback(() => {
    setShapes([]);
    setSelectedId(null);
  }, []);

  const addShapes = useCallback((added: CanvasShape[]) => {
    setShapes((prev) => [...prev, ...added]);
  }, []);

  const removeShapes = useCallback((ids: string[]) => {
    const drop = new Set(ids);
    setShapes((prev) => prev.filter((shape) => !drop.has(shape.id)));
    setSelectedId((current) => (current && drop.has(current) ? null : current));
  }, []);

  const translateShapes = useCallback((ids: string[], dx: number, dy: number) => {
    const move = new Set(ids);
    setShapes((prev) => prev.map((shape) => (move.has(shape.id) ? { ...shape, x: shape.x + dx, y: shape.y + dy } : shape)));
  }, []);

  return {
    shapes,
    selectedId,
    selectShape: setSelectedId,
    addShape,
    moveShape,
    resizeShape,
    relabelShape,
    removeShape,
    clear,
    addShapes,
    removeShapes,
    translateShapes,
  };
}
