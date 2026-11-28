import { useCallback, useEffect, useState } from 'react';
import type { NotebookEntry, NotebookEntryType, NotebookTable, UsefulLink } from '../types/models';
import { DEFAULT_VIEW_HEIGHT, GROW_STEP, MAX_VIEW_HEIGHT } from '../components/Notebook/canvas/canvasConstants';
import { createEmptyTable, toDateInputValue } from '../components/Notebook/entry/notebookEntryConfig';

// Editable draft of a Notebook entry: the simple fields (title, type, date,
// text, tables, links, canvas height). The canvas itself (strokes,
// shapes...) has its own hooks.
export function useEntryDraft(entry: NotebookEntry) {
  const [title, setTitle] = useState(entry.title);
  const [entryType, setEntryType] = useState<NotebookEntryType>(entry.entryType);
  const [classNumber, setClassNumber] = useState<string>(entry.classNumber != null ? String(entry.classNumber) : '');
  const [dateValue, setDateValue] = useState(toDateInputValue(entry.date));
  const [textContent, setTextContent] = useState(entry.textContent ?? '');
  const [tables, setTables] = useState<NotebookTable[]>(entry.tables ?? []);
  const [usefulLinks, setUsefulLinks] = useState<UsefulLink[]>(entry.usefulLinks ?? []);
  const [canvasHeight, setCanvasHeight] = useState<number>(entry.canvasHeight ?? DEFAULT_VIEW_HEIGHT);
  const [privateFromFriends, setPrivateFromFriends] = useState(entry.privateFromFriends ?? false);

  // Switching entry (another list item) must reset the whole editor - without
  // this the fields of the previous entry "leaked" into the next one.
  // Depends ONLY on the id: with auto save the server returns the saved entry,
  // and resetting the draft from it would erase what the user typed in the
  // meantime.
  useEffect(() => {
    setTitle(entry.title);
    setEntryType(entry.entryType);
    setClassNumber(entry.classNumber != null ? String(entry.classNumber) : '');
    setDateValue(toDateInputValue(entry.date));
    setTextContent(entry.textContent ?? '');
    setTables(entry.tables ?? []);
    setUsefulLinks(entry.usefulLinks ?? []);
    setCanvasHeight(entry.canvasHeight ?? DEFAULT_VIEW_HEIGHT);
    setPrivateFromFriends(entry.privateFromFriends ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id]);

  const addTable = useCallback((rows: number, cols: number) => {
    setTables((prev) => [...prev, createEmptyTable(rows, cols)]);
  }, []);

  const growCanvas = useCallback(() => {
    setCanvasHeight((prev) => Math.min(prev + GROW_STEP, MAX_VIEW_HEIGHT));
  }, []);

  return {
    title, setTitle,
    entryType, setEntryType,
    classNumber, setClassNumber,
    dateValue, setDateValue,
    textContent, setTextContent,
    tables, setTables,
    usefulLinks, setUsefulLinks,
    canvasHeight,
    privateFromFriends, setPrivateFromFriends,
    addTable,
    growCanvas,
  };
}
