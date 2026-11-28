import type {
  CanvasLink,
  CanvasShape,
  CanvasTextItem,
  NotebookEntryType,
  NotebookTable,
  Stroke,
  UsefulLink,
} from '../../../types/models';

// What the editor hands to Notebook.tsx when saving an entry.
export interface NotebookEntrySavePayload {
  title: string;
  entryType: NotebookEntryType;
  // null = no number (empty field or type other than CLASS).
  classNumber: number | null;
  textContent: string;
  drawingStrokes: Stroke[];
  tables: NotebookTable[];
  canvasShapes: CanvasShape[];
  canvasLinks: CanvasLink[];
  canvasTexts: CanvasTextItem[];
  usefulLinks: UsefulLink[];
  canvasHeight: number;
  date: string;
  privateFromFriends: boolean;
}
