// Fixed width viewBox: strokes stored in the DB are always in these
// coordinates, regardless of the size of the screen they were
// drawn on. The SVG scales visually via CSS width/height, but the
// internal coordinates (and so what goes to the API) never change with
// the viewport. Height is what varies per entry (NotebookEntry.canvasHeight).
export const VIEW_WIDTH = 800;
export const DEFAULT_VIEW_HEIGHT = 500;
export const MAX_VIEW_HEIGHT = 4000;
export const GROW_STEP = 400;

// Black/dark gray first (what most people use by default on real
// paper), then a handful of colors for highlighting. The canvas is
// deliberately a surface apart from the app's dark theme.
export const COLOR_SWATCHES = [
  '#1C1C1E', // preto
  '#44403C', // cinza-escuro
  '#B91C1C', // vermelho
  '#1D4ED8', // azul
  '#15803D', // verde
  '#B45309', // laranja/castanho
  '#7C3AED', // violet (app accent)
] as const;

// Color of the canvas "paper"; link labels use it as an outline.
export const CANVAS_PAPER_COLOR = '#F5F1E8';

export type DrawTool = 'pen' | 'eraser' | 'text' | 'select';

// Selection box outline (app violet, over the paper).
export const SELECTION_STROKE_COLOR = '#7C3AED';
