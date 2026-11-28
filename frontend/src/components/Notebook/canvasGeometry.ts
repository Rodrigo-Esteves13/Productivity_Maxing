import type { CanvasShape } from '../../types/models';

export interface Point {
  x: number;
  y: number;
}

function centerOf(shape: CanvasShape): Point {
  return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
}

// Point where the line from the center of `shape` to `target` crosses the outline
// of the `shape` rectangle. It gives the "draw.io effect" of the line
// starting/ending at the box edge instead of visually crossing over
// it. Standard point-rectangle clipping algebra: scales the
// center->target vector by the smallest factor that brings it onto one of the
// 4 edges.
function clipPointToRectEdge(shape: CanvasShape, target: Point): Point {
  const center = centerOf(shape);
  const dx = target.x - center.x;
  const dy = target.y - center.y;

  if (dx === 0 && dy === 0) return center;

  const halfWidth = shape.width / 2;
  const halfHeight = shape.height / 2;
  const scaleX = dx !== 0 ? halfWidth / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? halfHeight / Math.abs(dy) : Infinity;
  const scale = Math.min(scaleX, scaleY);

  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

/**
 * The two points (edge of `from`, edge of `to`) that define the line of
 * a link between two shapes, recomputed from the current position
 * of both. This is what makes the link "follow" the shape when dragged
 * (NotebookCanvas re-renders the links on every change of shapes.shapes).
 */
export function computeLinkEndpoints(from: CanvasShape, to: CanvasShape): { start: Point; end: Point } {
  return {
    start: clipPointToRectEdge(from, centerOf(to)),
    end: clipPointToRectEdge(to, centerOf(from)),
  };
}
