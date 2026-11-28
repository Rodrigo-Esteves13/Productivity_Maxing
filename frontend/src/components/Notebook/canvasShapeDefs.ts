import type { CanvasShapeType } from '../../types/models';

export interface CanvasShapeDef {
  type: CanvasShapeType;
  /** Short label shown on the palette button. */
  paletteLabel: string;
  /** Pre-filled into the shape's own label when it's first added. */
  defaultLabel: string;
  fill: string;
  stroke: string;
  defaultWidth: number;
  defaultHeight: number;
  /** Visible outline: 'circle' (router/AP, Cisco style) or 'rect' (the others). */
  boundary: 'circle' | 'rect';
}

// Colors per type (not all violet) just to make it easy to tell a
// router from a cloud by eye, in a diagram with several. Same criterion
// as StatusBadge/DifficultyBadge in the rest of the app (color = category).
// Router and AP use boundary 'circle' and therefore width=height (which is what
// gives a circle, not an ellipse). See NotebookShapeNode.tsx.
export const CANVAS_SHAPE_DEFS: CanvasShapeDef[] = [
  { type: 'router', paletteLabel: 'Router', defaultLabel: 'R1', fill: '#DBEAFE', stroke: '#1D4ED8', defaultWidth: 70, defaultHeight: 70, boundary: 'circle' },
  { type: 'switch', paletteLabel: 'Switch', defaultLabel: 'SW1', fill: '#DCFCE7', stroke: '#15803D', defaultWidth: 90, defaultHeight: 60, boundary: 'rect' },
  { type: 'firewall', paletteLabel: 'Firewall', defaultLabel: 'FW1', fill: '#FEE2E2', stroke: '#B91C1C', defaultWidth: 90, defaultHeight: 60, boundary: 'rect' },
  { type: 'server', paletteLabel: 'Server', defaultLabel: 'SRV1', fill: '#EDE9FE', stroke: '#7C3AED', defaultWidth: 70, defaultHeight: 90, boundary: 'rect' },
  { type: 'pc', paletteLabel: 'PC', defaultLabel: 'PC1', fill: '#FEF3C7', stroke: '#B45309', defaultWidth: 80, defaultHeight: 60, boundary: 'rect' },
  { type: 'cloud', paletteLabel: 'Cloud', defaultLabel: 'Internet', fill: '#F1F5F9', stroke: '#475569', defaultWidth: 120, defaultHeight: 70, boundary: 'rect' },
  { type: 'ap', paletteLabel: 'AP', defaultLabel: 'AP1', fill: '#FCE7F3', stroke: '#BE185D', defaultWidth: 70, defaultHeight: 70, boundary: 'circle' },
];

export function getShapeDef(type: CanvasShapeType): CanvasShapeDef {
  return CANVAS_SHAPE_DEFS.find((def) => def.type === type) ?? CANVAS_SHAPE_DEFS[0];
}

