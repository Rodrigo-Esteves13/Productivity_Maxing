import { useState } from 'react';
import { getNotebookEntriesFull } from '../api/notebookService';
import { useI18n } from '../i18n/useI18n';
import { courseToMarkdown, entryTitle, entryToMarkdown, markdownFileName } from '../lib/notebookMarkdown';
import { downloadTextFile } from '../utils/downloadTextFile';
import type { Area, NotebookEntry } from '../types/models';

const MARKDOWN_MIME = 'text/markdown;charset=utf-8';

// Export the open note or the whole course in Markdown.
export function useNotebookExport(selectedArea: Area | null) {
  const { t } = useI18n();
  const [isExportingCourse, setIsExportingCourse] = useState(false);
  const [exportError, setExportError] = useState('');

  // The open entry is already complete in memory: downloads right away.
  const exportEntry = (entry: NotebookEntry) => {
    if (!selectedArea) return;
    downloadTextFile(
      entryToMarkdown(entry, selectedArea.name, t),
      markdownFileName(selectedArea.name, entry.date.slice(0, 10), entryTitle(entry, t)),
      MARKDOWN_MIME,
    );
  };

  // The list only has summaries: the whole course requests the full content.
  const exportCourse = async () => {
    if (!selectedArea || isExportingCourse) return;
    setIsExportingCourse(true);
    setExportError('');
    try {
      const fullEntries = await getNotebookEntriesFull(selectedArea.id);
      downloadTextFile(courseToMarkdown(selectedArea.name, fullEntries, t), markdownFileName(selectedArea.name), MARKDOWN_MIME);
    } catch {
      setExportError(t('notebook.export.error'));
    } finally {
      setIsExportingCourse(false);
    }
  };

  return { isExportingCourse, exportError, exportEntry, exportCourse };
}
