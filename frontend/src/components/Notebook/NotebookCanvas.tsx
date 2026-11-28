import { useState } from 'react';
import type { UseDrawingCanvasResult } from '../../hooks/useDrawingCanvas';
import type { UseCanvasShapesResult } from '../../hooks/useCanvasShapes';
import type { UseCanvasLinksResult } from '../../hooks/useCanvasLinks';
import type { UseCanvasTextsResult } from '../../hooks/useCanvasTexts';
import { useCanvasInteraction } from '../../hooks/useCanvasInteraction';
import NotebookShapeNode from './NotebookShapeNode';
import NotebookTextNode from './NotebookTextNode';
import CanvasDrawToolbar from './canvas/CanvasDrawToolbar';
import CanvasShapesToolbar from './canvas/CanvasShapesToolbar';
import CanvasStrokesLayer from './canvas/CanvasStrokesLayer';
import CanvasLinksLayer from './canvas/CanvasLinksLayer';
import TextEditOverlay from './canvas/TextEditOverlay';
import CanvasSelectionBar from './canvas/CanvasSelectionBar';
import {
  CANVAS_PAPER_COLOR,
  DEFAULT_VIEW_HEIGHT,
  MAX_VIEW_HEIGHT,
  SELECTION_STROKE_COLOR,
  VIEW_WIDTH,
} from './canvas/canvasConstants';
import type { DrawTool } from './canvas/canvasConstants';
import { useI18n } from '../../i18n/useI18n';

interface NotebookCanvasProps {
  canvas: UseDrawingCanvasResult;
  shapes: UseCanvasShapesResult;
  links: UseCanvasLinksResult;
  texts: UseCanvasTextsResult;
  // Disables pointer event capture without hiding the drawing already made.
  // Used when the entry is only being viewed, not edited.
  readOnly?: boolean;
  // viewBox height (width is always VIEW_WIDTH). Defaults to
  // DEFAULT_VIEW_HEIGHT when the entry does not have a saved canvasHeight
  // yet. See NotebookEntry.canvasHeight in the schema.
  canvasHeight?: number;
  // Present only when editable. Shows the "Add more space" button that
  // increases canvasHeight by GROW_STEP, up to MAX_VIEW_HEIGHT. Solves
  // "I ran out of space in the middle of class" without touching the data model.
  onGrowCanvas?: () => void;
}

// Gap between what is selected and the outline drawn around it.
const SELECTION_PADDING = 6;

function cursorClassFor(tool: DrawTool, readOnly: boolean): string {
  if (readOnly) return '';
  if (tool === 'eraser') return 'touch-none cursor-cell';
  if (tool === 'text') return 'touch-none cursor-text';
  if (tool === 'select') return 'touch-none cursor-default';
  return 'touch-none cursor-crosshair';
}

export default function NotebookCanvas({
  canvas,
  shapes,
  links,
  texts,
  readOnly = false,
  canvasHeight,
  onGrowCanvas,
}: NotebookCanvasProps) {
  const { t } = useI18n();
  const viewHeight = canvasHeight ?? DEFAULT_VIEW_HEIGHT;
  const [tool, setTool] = useState<DrawTool>('pen');

  const { svgRef, toSvgPoint, selectedShape, selectedLink, selectedText, deleteSelectedShape, selection, svgHandlers } =
    useCanvasInteraction({ canvas, shapes, links, texts, tool, onToolChange: setTool, readOnly, viewHeight });

  const shapesById = new Map(shapes.shapes.map((shape) => [shape.id, shape]));
  const editingText = texts.texts.find((item) => item.id === texts.editingId) ?? null;

  return (
    <div className="space-y-2">
      {!readOnly && (
        <>
          <CanvasDrawToolbar
            canvas={canvas}
            texts={texts}
            selectedText={selectedText}
            tool={tool}
            onToolChange={setTool}
          />
          <CanvasShapesToolbar
            shapes={shapes}
            links={links}
            selectedShape={selectedShape}
            selectedLink={selectedLink}
            onDeleteSelectedShape={deleteSelectedShape}
          />
        </>
      )}

      {/* Paper-like background on purpose, not the dark Nightshade of the rest
          of the app. It is a writing surface, not a UI panel, and
          black ink (the default of almost everyone) is only visible this way.
          "relative" here is what allows the text editing input
          to be positioned exactly over the right spot. */}
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
          // Focusable only when editable. It is what makes the keyboard
          // Delete/Backspace erase the selected shape/link/text without
          // interfering with any input outside the canvas.
          tabIndex={readOnly ? undefined : 0}
          style={{ backgroundColor: CANVAS_PAPER_COLOR }}
          className={`w-full rounded-lg border border-neutral-800 outline-none ${cursorClassFor(tool, readOnly)}`}
          {...svgHandlers}
        >
          <CanvasStrokesLayer strokes={canvas.strokes} currentStroke={canvas.currentStroke} />
          <CanvasLinksLayer links={links} shapesById={shapesById} readOnly={readOnly} />

          {shapes.shapes.map((shape) => (
            <NotebookShapeNode
              key={shape.id}
              shape={shape}
              isSelected={shape.id === shapes.selectedId}
              readOnly={readOnly}
              connectMode={links.connectMode}
              isLinkSource={shape.id === links.pendingSourceId}
              toSvgPoint={toSvgPoint}
              onSelect={() => shapes.selectShape(shape.id)}
              onMove={(x, y) => shapes.moveShape(shape.id, x, y)}
              onResize={(width, height) => shapes.resizeShape(shape.id, width, height)}
              onLinkClick={() => links.handleShapeClick(shape.id)}
            />
          ))}

          {texts.texts.map((item) => (
            <NotebookTextNode
              key={item.id}
              item={item}
              isSelected={item.id === texts.selectedId}
              isEditing={item.id === texts.editingId}
              readOnly={readOnly}
              toSvgPoint={toSvgPoint}
              onSelect={() => texts.selectText(item.id)}
              onMove={(x, y) => texts.moveText(item.id, x, y)}
              onStartEdit={() => texts.startEditing(item.id)}
            />
          ))}

          {/* Box selection: the box being dragged and the outline of
              what got selected. They do not receive clicks. */}
          {selection.marquee && (
            <rect
              {...selection.marquee}
              fill={SELECTION_STROKE_COLOR}
              fillOpacity={0.08}
              stroke={SELECTION_STROKE_COLOR}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          )}
          {selection.bounds && !selection.marquee && (
            <rect
              x={selection.bounds.x - SELECTION_PADDING}
              y={selection.bounds.y - SELECTION_PADDING}
              width={selection.bounds.width + SELECTION_PADDING * 2}
              height={selection.bounds.height + SELECTION_PADDING * 2}
              fill="none"
              stroke={SELECTION_STROKE_COLOR}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}
        </svg>

        {!readOnly && (tool === 'select' || selection.hasSelection) && (
          <CanvasSelectionBar selection={selection} onPasted={() => setTool('select')} />
        )}

        {editingText && (
          <TextEditOverlay
            key={editingText.id}
            item={editingText}
            svgRef={svgRef}
            onChangeText={(text) => texts.updateText(editingText.id, text)}
            onCommit={texts.stopEditing}
          />
        )}
      </div>

      {!readOnly && onGrowCanvas && (
        <button
          type="button"
          onClick={onGrowCanvas}
          disabled={viewHeight >= MAX_VIEW_HEIGHT}
          className="mt-2 w-full rounded-md border border-dashed border-neutral-700 py-1.5 text-xs font-medium text-neutral-400 hover:border-violet-500 hover:text-violet-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-neutral-700 disabled:hover:text-neutral-400"
        >
          {viewHeight >= MAX_VIEW_HEIGHT ? t('ui.maxWhiteboardSize') : t('ui.addMoreSpace')}
        </button>
      )}
    </div>
  );
}
