import { useEffect, useMemo, useRef, useState } from 'react';
import type { Area, ChangeProposalFields, NotebookEntry } from '../../types/models';
import { useDrawingCanvas } from '../../hooks/useDrawingCanvas';
import { useCanvasShapes } from '../../hooks/useCanvasShapes';
import { useCanvasLinks } from '../../hooks/useCanvasLinks';
import { useCanvasTexts } from '../../hooks/useCanvasTexts';
import { useTextareaInsertion } from '../../hooks/useTextareaInsertion';
import { useEntryDraft } from '../../hooks/useEntryDraft';
import { useEntryAutosave } from '../../hooks/useEntryAutosave';
import { useUndoHistory } from '../../hooks/useUndoHistory';
import { useNotebookAutosavePref } from '../../hooks/useNotebookAutosavePref';
import { useConfirmDelete } from '../../hooks/useConfirmDelete';
import { useEntryShare } from '../../hooks/useEntryShare';
import type { UseEntryShareResult } from '../../hooks/useEntryShare';
import DeleteEntryModal from './DeleteEntryModal';
import MoveEntryModal from './MoveEntryModal';
import NotebookEntryShare from './NotebookEntryShare';
import EntrySheet from './entry/EntrySheet';
import EntryToolbar from './entry/EntryToolbar';
import EntryTitle from './entry/EntryTitle';
import WhiteboardSection from './entry/WhiteboardSection';
import EntryNotesSection from './entry/EntryNotesSection';
import UsefulLinksSection from './entry/UsefulLinksSection';
import { AttachmentsSection, PhotosSection } from './entry/EntryFilesSection';
import { MAX_TEXT_CONTENT_LENGTH } from './entry/notebookEntryConfig';
import type { NotebookEntrySavePayload } from './entry/entryTypes';
import Button from '../UI/Button';
import { useI18n } from '../../i18n/useI18n';
import { useFeedback } from '../../context/useFeedback';
import { clearUnsavedEntryDraft, readUnsavedEntryDraft, saveUnsavedEntryDraft } from '../../lib/unsavedEntryDrafts';

interface NotebookEntryEditorProps {
  entry: NotebookEntry;
  // Highest classNumber already used in this Area (among CLASS entries) + 1.
  // Computed in Notebook.tsx from the entries already loaded, only
  // used as placeholder/suggestion when the field is empty, never
  // forces the value.
  suggestedClassNumber: number;
  // True only on the just created entry. Nothing to break, so
  // it opens straight in edit mode instead of the default read mode.
  startInEditMode?: boolean;
  // Called by auto save (and by "Done"/Ctrl+S). Never closes editing.
  onSave: (payload: NotebookEntrySavePayload) => Promise<void>;
  onDelete: () => Promise<void>;
  onUploadPhoto: (file: File) => Promise<void>;
  onDeletePhoto: (photoId: string) => Promise<void>;
  onUploadAttachment: (file: File) => Promise<void>;
  onDeleteAttachment: (attachmentId: string) => Promise<void>;
  // Downloads the entry (as saved) in Markdown.
  onExport?: () => void;
  // Courses the entry can go to, and the move itself.
  moveTargets: Area[];
  onMove: (areaId: string) => Promise<void>;
  // Starts using this server version as base (conflict resolved).
  onAdoptServerVersion: (entry: NotebookEntry) => void;
  // Remounts the editor with the current entry (others' version, restored copy).
  onReopen: () => void;
  // An approved proposal changed the entry on the server: update the cache.
  onProposalApplied?: () => void;
}

// Thin wrapper: only manages read vs edit. Always opens in read mode (fear of
// accidentally changing an entry when just consulting it). In edit mode everything is
// saved automatically (useEntryAutosave); "Done" saves what is left and goes back to
// read mode.
export default function NotebookEntryEditor({
  entry,
  suggestedClassNumber,
  startInEditMode = false,
  onSave,
  onProposalApplied,
  ...handlers
}: NotebookEntryEditorProps) {
  const [isEditing, setIsEditing] = useState(startInEditMode);
  // An approved editor proposal changes title/notes on the server: the
  // form receives them here so the draft (and the auto save) keeps them.
  const [applied, setApplied] = useState<{ seq: number; fields: ChangeProposalFields } | null>(null);
  const share = useEntryShare(entry.id, (fields) => {
    setApplied((prev) => ({ seq: (prev?.seq ?? 0) + 1, fields }));
    onProposalApplied?.();
  });

  return (
    <NotebookEntryEditorForm
      entry={entry}
      share={share}
      appliedChanges={applied}
      suggestedClassNumber={suggestedClassNumber}
      isEditing={isEditing}
      onRequestEdit={() => setIsEditing(true)}
      onFinishEdit={() => setIsEditing(false)}
      onSave={onSave}
      {...handlers}
    />
  );
}

interface NotebookEntryEditorFormProps extends Omit<NotebookEntryEditorProps, 'startInEditMode' | 'onProposalApplied'> {
  share: UseEntryShareResult;
  appliedChanges: { seq: number; fields: ChangeProposalFields } | null;
  isEditing: boolean;
  onRequestEdit: () => void;
  onFinishEdit: () => void;
}

function NotebookEntryEditorForm({
  entry,
  share,
  appliedChanges,
  suggestedClassNumber,
  isEditing,
  onRequestEdit,
  onFinishEdit,
  onSave,
  onDelete,
  onUploadPhoto,
  onDeletePhoto,
  onUploadAttachment,
  onDeleteAttachment,
  onExport,
  moveTargets,
  onMove,
  onAdoptServerVersion,
  onReopen,
}: NotebookEntryEditorFormProps) {
  const { t } = useI18n();
  const { notify } = useFeedback();
  const draft = useEntryDraft(entry);
  const canvas = useDrawingCanvas(entry.drawingStrokes ?? []);
  const shapeLayer = useCanvasShapes(entry.canvasShapes ?? []);
  const linkLayer = useCanvasLinks(entry.canvasLinks ?? []);
  const textLayer = useCanvasTexts(entry.canvasTexts ?? []);
  const { textareaRef, insertAtCursor } = useTextareaInsertion(draft.textContent, draft.setTextContent);
  const deletion = useConfirmDelete(onDelete, () => notify(t('notebook.deleteError'), 'error'));

  // Applies to the draft what an approved proposal changed on the server.
  useEffect(() => {
    if (!appliedChanges) return;
    const { title, textContent, usefulLinks } = appliedChanges.fields;
    if (title !== undefined) draft.setTitle(title);
    if (textContent !== undefined) draft.setTextContent(textContent);
    if (usefulLinks !== undefined) draft.setUsefulLinks(usefulLinks);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reacts to a newly applied proposal (seq)
  }, [appliedChanges?.seq]);

  // Original date only serves as fallback if the date field becomes invalid;
  // in a ref so the server response does not rebuild the payload.
  const fallbackDateRef = useRef(entry.date);

  const payload = useMemo<NotebookEntrySavePayload>(() => {
    // null (not undefined) so the backend clears the old number.
    const parsedClassNumber = draft.classNumber.trim() ? Number(draft.classNumber) : null;
    // Local noon prevents the date from jumping a day due to UTC
    // rounding. The user chose a DAY, not a time.
    const parsedDate = new Date(`${draft.dateValue}T12:00:00`);
    return {
      title: draft.title,
      entryType: draft.entryType,
      classNumber: draft.entryType === 'CLASS' ? parsedClassNumber : null,
      textContent: draft.textContent,
      drawingStrokes: canvas.strokes,
      tables: draft.tables,
      canvasShapes: shapeLayer.shapes,
      canvasLinks: linkLayer.links,
      canvasTexts: textLayer.texts,
      usefulLinks: draft.usefulLinks,
      canvasHeight: draft.canvasHeight,
      privateFromFriends: draft.privateFromFriends,
      date: Number.isNaN(parsedDate.getTime()) ? fallbackDateRef.current : parsedDate.toISOString(),
    };
  }, [
    draft.title,
    draft.entryType,
    draft.classNumber,
    draft.textContent,
    draft.tables,
    draft.usefulLinks,
    draft.canvasHeight,
    draft.privateFromFriends,
    draft.dateValue,
    canvas.strokes,
    shapeLayer.shapes,
    linkLayer.links,
    textLayer.texts,
  ]);

  // Undo/redo of text, title, tables and links. The whiteboard has its own
  // undo (per stroke), so it is left out.
  const undoSnapshot = useMemo(
    () => ({
      title: draft.title,
      textContent: draft.textContent,
      tables: draft.tables,
      usefulLinks: draft.usefulLinks,
    }),
    [draft.title, draft.textContent, draft.tables, draft.usefulLinks],
  );
  const history = useUndoHistory(
    undoSnapshot,
    (snap) => {
      draft.setTitle(snap.title);
      draft.setTextContent(snap.textContent);
      draft.setTables(snap.tables);
      draft.setUsefulLinks(snap.usefulLinks);
    },
    entry.id,
  );

  const { autosaveEnabled, setAutosaveEnabled } = useNotebookAutosavePref();
  const autosave = useEntryAutosave({
    enabled: isEditing,
    auto: autosaveEnabled,
    payload,
    blocked: draft.textContent.length > MAX_TEXT_CONTENT_LENGTH,
    textLength: draft.textContent.length,
    onSave,
    // Leaving the entry with the save failing: keeps the copy in this tab
    // and warns (the editor is no longer on screen to show the error).
    onLeaveSaveFailed: (unsavedPayload) => {
      saveUnsavedEntryDraft(entry.id, unsavedPayload);
      notify(t('notebook.unsaved.leaveFailed', { title: unsavedPayload.title }), 'error');
    },
  });

  // Copy left unsaved the last time this entry was left.
  const [unsaved, setUnsaved] = useState(() => readUnsavedEntryDraft<NotebookEntrySavePayload>(entry.id));
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const restoreUnsaved = async () => {
    if (!unsaved) return;
    setIsRestoring(true);
    setRestoreError('');
    try {
      await onSave(unsaved);
      clearUnsavedEntryDraft(entry.id);
      onReopen();
    } catch {
      setRestoreError(t('notebook.unsaved.restoreError'));
      setIsRestoring(false);
    }
  };
  const discardUnsaved = () => {
    clearUnsavedEntryDraft(entry.id);
    setUnsaved(null);
  };

  // Conflict: someone saved this entry after it was opened here.
  const keepMine = () => {
    if (!autosave.conflict) return;
    onAdoptServerVersion(autosave.conflict);
    void autosave.keepMine();
  };
  const useTheirs = () => {
    const current = autosave.conflict;
    if (!current) return;
    autosave.discard();
    clearUnsavedEntryDraft(entry.id);
    onAdoptServerVersion(current);
    onReopen();
  };

  const handleDone = async () => {
    const ok = await autosave.flush();
    if (ok) onFinishEdit();
  };

  const [isMoveOpen, setIsMoveOpen] = useState(false);
  // In edit mode, saves what is left before moving the entry.
  const moveEntry = async (areaId: string) => {
    if (isEditing && !(await autosave.flush())) throw new Error('unsaved');
    await onMove(areaId);
  };

  // Ctrl/Cmd+S saves now (without waiting for auto save). The ref avoids
  // re-registering the listener on every render.
  const flushRef = useRef(autosave.flush);
  flushRef.current = autosave.flush;
  const historyRef = useRef(history);
  historyRef.current = history;
  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        void flushRef.current();
        return;
      }
      // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y use the draft history (the native
      // textarea undo is lost when text is inserted by code). The
      // whiteboard is marked with data-native-undo and keeps its own undo.
      const isUndoKey = key === 'z' || key === 'y';
      if (!isUndoKey || (e.target instanceof Element && e.target.closest('[data-native-undo]'))) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) historyRef.current.redo();
      else historyRef.current.undo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditing]);

  return (
    <>
      {autosave.status === 'conflict' && autosave.conflict && (
        <div role="alert" className="mb-3 space-y-2 rounded-lg border border-amber-800/60 bg-amber-950/20 p-3 text-sm text-amber-200">
          <p>{t('notebook.conflict.message')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={keepMine}>
              {t('notebook.conflict.keepMine')}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={useTheirs}>
              {t('notebook.conflict.useTheirs')}
            </Button>
          </div>
        </div>
      )}
      {unsaved && (
        <div role="status" className="mb-3 space-y-2 rounded-lg border border-violet-800/60 bg-violet-950/20 p-3 text-sm text-violet-200">
          <p>{t('notebook.unsaved.found')}</p>
          {restoreError && <p className="text-xs text-red-400">{restoreError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={isRestoring} onClick={() => void restoreUnsaved()}>
              {t('notebook.unsaved.restore')}
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={isRestoring} onClick={discardUnsaved}>
              {t('notebook.unsaved.discard')}
            </Button>
          </div>
        </div>
      )}
      <EntrySheet
        toolbar={
          <EntryToolbar
            isEditing={isEditing}
            entryType={draft.entryType}
            classNumber={draft.classNumber}
            dateValue={draft.dateValue}
            suggestedClassNumber={suggestedClassNumber}
            autosaveStatus={autosave.status}
            autosaveSavedAt={autosave.savedAt}
            autosaveError={autosave.error}
            isDoneDisabled={autosave.status === 'saving'}
            privateFromFriends={draft.privateFromFriends}
            onPrivateToggle={() => draft.setPrivateFromFriends(!draft.privateFromFriends)}
            autosaveEnabled={autosaveEnabled}
            onAutosaveToggle={() => setAutosaveEnabled(!autosaveEnabled)}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={history.undo}
            onRedo={history.redo}
            onEntryTypeChange={draft.setEntryType}
            onClassNumberChange={draft.setClassNumber}
            onDateChange={draft.setDateValue}
            onRequestEdit={onRequestEdit}
            onDone={() => void handleDone()}
            onRetry={() => void autosave.flush()}
            onRequestDelete={deletion.request}
            onExport={onExport}
            onRequestMove={() => setIsMoveOpen(true)}
          />
        }
      >
        <div className="space-y-3">
          <EntryTitle title={draft.title} isEditing={isEditing} onTitleChange={draft.setTitle} />
          <NotebookEntryShare share={share} currentTitle={draft.title} currentText={draft.textContent} />
        </div>

        <EntryNotesSection
          isEditing={isEditing}
          textContent={draft.textContent}
          onTextChange={draft.setTextContent}
          textareaRef={textareaRef}
          onInsert={insertAtCursor}
          tables={draft.tables}
          onTablesChange={draft.setTables}
          onAddTable={draft.addTable}
        />

        <UsefulLinksSection isEditing={isEditing} links={draft.usefulLinks} onChange={draft.setUsefulLinks} />

        <WhiteboardSection
          canvas={canvas}
          shapes={shapeLayer}
          links={linkLayer}
          texts={textLayer}
          isEditing={isEditing}
          canvasHeight={draft.canvasHeight}
          onGrowCanvas={draft.growCanvas}
        />

        <AttachmentsSection
          isEditing={isEditing}
          attachments={entry.attachments}
          onUpload={onUploadAttachment}
          onDelete={onDeleteAttachment}
        />

        <PhotosSection isEditing={isEditing} photos={entry.photos} onUpload={onUploadPhoto} onDelete={onDeletePhoto} />
      </EntrySheet>

      {isMoveOpen && <MoveEntryModal targets={moveTargets} onClose={() => setIsMoveOpen(false)} onMove={moveEntry} />}

      {deletion.isConfirming && (
        <DeleteEntryModal
          isDeleting={deletion.isDeleting}
          onCancel={deletion.cancel}
          onConfirm={() => void deletion.confirm()}
        />
      )}
    </>
  );
}
