import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { CanvasShape } from '../../types/models';
import { getShapeDef } from './canvasShapeDefs';
import NotebookShapeIcon from './NotebookShapeIcon';

export interface SvgPoint {
  x: number;
  y: number;
}

interface NotebookShapeNodeProps {
  shape: CanvasShape;
  isSelected: boolean;
  readOnly: boolean;
  /** True while Connect mode is on - clicks pick link endpoints instead of dragging. */
  connectMode: boolean;
  /** True when this shape is the pending first endpoint of a link being created. */
  isLinkSource: boolean;
  /** Converts a pointer event's client coordinates into the canvas's fixed viewBox coordinates. */
  toSvgPoint: (e: ReactPointerEvent<SVGElement>) => SvgPoint | null;
  onSelect: () => void;
  onMove: (x: number, y: number) => void;
  onResize: (width: number, height: number) => void;
  onLinkClick: () => void;
}

const HANDLE_SIZE = 14;

// One <g> per shape, with its own drag/resize logic,
// the same pointer capture pattern NotebookCanvas already uses for
// strokes (setPointerCapture on the clicked element, not on the parent <svg>), only
// here in two different handlers (body vs. resize handle) so
// dragging and resizing do not both fire at the same time.
export default function NotebookShapeNode({
  shape,
  isSelected,
  readOnly,
  connectMode,
  isLinkSource,
  toSvgPoint,
  onSelect,
  onMove,
  onResize,
  onLinkClick,
}: NotebookShapeNodeProps) {
  const def = getShapeDef(shape.type);
  const dragRef = useRef<{ startPoint: SvgPoint; startX: number; startY: number } | null>(null);
  const resizeRef = useRef<{ startPoint: SvgPoint; startWidth: number; startHeight: number } | null>(null);

  const handleBodyPointerDown = (e: ReactPointerEvent<SVGRectElement>) => {
    if (readOnly) return;
    e.stopPropagation();

    // In Connect mode, a click picks the shape as start/end point
    // of the link, it does not drag. Outside that mode, normal
    // select + drag behavior.
    if (connectMode) {
      onLinkClick();
      return;
    }

    onSelect();
    const point = toSvgPoint(e);
    if (!point) return;
    dragRef.current = { startPoint: point, startX: shape.x, startY: shape.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBodyPointerMove = (e: ReactPointerEvent<SVGRectElement>) => {
    if (!dragRef.current) return;
    const point = toSvgPoint(e);
    if (!point) return;
    const { startPoint, startX, startY } = dragRef.current;
    onMove(startX + (point.x - startPoint.x), startY + (point.y - startPoint.y));
  };

  const handleBodyPointerUp = () => {
    dragRef.current = null;
  };

  const handleResizePointerDown = (e: ReactPointerEvent<SVGRectElement>) => {
    if (readOnly) return;
    e.stopPropagation();
    const point = toSvgPoint(e);
    if (!point) return;
    resizeRef.current = { startPoint: point, startWidth: shape.width, startHeight: shape.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: ReactPointerEvent<SVGRectElement>) => {
    if (!resizeRef.current) return;
    const point = toSvgPoint(e);
    if (!point) return;
    const { startPoint, startWidth, startHeight } = resizeRef.current;
    onResize(startWidth + (point.x - startPoint.x), startHeight + (point.y - startPoint.y));
  };

  const handleResizePointerUp = () => {
    resizeRef.current = null;
  };

  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  const highlightColor = isLinkSource ? '#2563EB' : isSelected ? '#7C3AED' : undefined;
  const isHighlighted = isLinkSource || isSelected;
  const cursorClass = readOnly ? '' : connectMode ? 'cursor-crosshair' : 'cursor-move';

  // Uniform scale (not width/100 and height/100 separately). In a
  // non-square shape (the cloud is 120x70, for example), scaling the two
  // axes differently distorted the icon arcs (circles
  // became ellipses). The smaller dimension is used and the icon is centered inside
  // the box, with margin on the larger axis instead of stretching.
  const iconScale = Math.min(shape.width, shape.height) / 100;
  const iconX = shape.x + (shape.width - 100 * iconScale) / 2;
  const iconY = shape.y + (shape.height - 100 * iconScale) / 2;

  return (
    <g>
      {/* Visible outline. Circle for router/AP (Cisco convention),
          rounded rectangle for the rest. No handlers of its own: what
          captures the pointer is always the transparent rect at the end of this <g>. */}
      {def.boundary === 'circle' ? (
        <circle
          cx={cx}
          cy={cy}
          r={Math.min(shape.width, shape.height) / 2}
          fill={def.fill}
          stroke={highlightColor ?? def.stroke}
          strokeWidth={isHighlighted ? 2.5 : 1.5}
          strokeDasharray={isHighlighted ? '6 3' : undefined}
        />
      ) : (
        <rect
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={8}
          fill={def.fill}
          stroke={highlightColor ?? def.stroke}
          strokeWidth={isHighlighted ? 2.5 : 1.5}
          strokeDasharray={isHighlighted ? '6 3' : undefined}
        />
      )}

      {/* Simplified Cisco-like glyph (see NotebookShapeIcon.tsx),
          drawn in a 0-100 space and scaled to fit the shape. The
          clip-path ensures nothing (the firewall in particular, which
          bleeds outside 0-100 on purpose so the brick pattern
          stays consistent at the ends) leaks out of the visible box/circle. */}
      <g transform={`translate(${iconX} ${iconY}) scale(${iconScale})`}>
        <defs>
          <clipPath id={`shape-icon-clip-${shape.id}`}>
            {def.boundary === 'circle' ? (
              <circle cx={50} cy={50} r={50} />
            ) : (
              <rect x={0} y={0} width={100} height={100} rx={8} />
            )}
          </clipPath>
        </defs>
        <g clipPath={`url(#shape-icon-clip-${shape.id})`}>
          <NotebookShapeIcon type={shape.type} stroke={def.stroke} />
        </g>
      </g>

      {/* Label above the shape (not inside): "R1", "SW1", etc. */}
      <text
        x={cx}
        y={shape.y - 8}
        textAnchor="middle"
        fontSize={12}
        fontWeight={600}
        fill="#1C1C1E"
        className="select-none"
      >
        {shape.label}
      </text>

      {/* Interaction area, always above the outline/icon/label
          (except the resize handle, drawn next and therefore even
          higher). Captures clicks across the whole bounding box, even
          when the visible outline is a circle smaller than that
          box. Invisible on purpose (transparent fill), only
          pointerEvents="all" ensures it stays clickable. */}
      <rect
        x={shape.x}
        y={shape.y}
        width={shape.width}
        height={shape.height}
        fill="transparent"
        pointerEvents="all"
        className={cursorClass}
        onPointerDown={handleBodyPointerDown}
        onPointerMove={handleBodyPointerMove}
        onPointerUp={handleBodyPointerUp}
        onPointerLeave={handleBodyPointerUp}
      />

      {isSelected && !readOnly && !connectMode && (
        <g>
          {/* Touch target larger than the visible square. 14 units
              scaled to a phone screen gives about 6 real px, far
              below the tappable minimum (~44px); this invisible 30
              unit area solves that without changing the desktop look. */}
          <rect
            x={shape.x + shape.width - 15}
            y={shape.y + shape.height - 15}
            width={30}
            height={30}
            fill="transparent"
            pointerEvents="all"
            className="cursor-nwse-resize"
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerLeave={handleResizePointerUp}
          />
          <rect
            x={shape.x + shape.width - HANDLE_SIZE / 2}
            y={shape.y + shape.height - HANDLE_SIZE / 2}
            width={HANDLE_SIZE}
            height={HANDLE_SIZE}
            rx={2}
            fill="#7C3AED"
            pointerEvents="none"
          />
        </g>
      )}
    </g>
  );
}
