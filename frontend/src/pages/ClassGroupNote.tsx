import { useNavigate, useParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import ErrorState from '../components/UI/ErrorState';
import DocumentSkeleton from '../components/UI/DocumentSkeleton';
import Button from '../components/UI/Button';
import SaveStatusText from '../components/Collab/SaveStatusText';
import VersionConflictBanner from '../components/Collab/VersionConflictBanner';
import ConfirmActionDialog from '../components/ClassGroup/ConfirmActionDialog';
import { CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH, CLASS_GROUP_NOTE_TITLE_MAX_LENGTH } from '../components/ClassGroup/classGroupConfig';
import { deleteClassGroupNote } from '../api/classGroupsService';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useClassGroupDetail, useClassGroupNote } from '../hooks/useClassGroups';
import { useConfirmAction } from '../hooks/useConfirmAction';
import { useI18n } from '../i18n/useI18n';
import { CLASS_GROUPS_PATH, classGroupPath } from '../lib/appLinks';
import { openLinkOnModClick } from '../lib/ctrlClickLink';

// Class group note: title and text that save themselves, with a conflict warning
// when another member saves at the same time. Without permission, read only.
export default function ClassGroupNote() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { classGroupId = '', noteId = '' } = useParams<{ classGroupId: string; noteId: string }>();
  const { data: classGroup, reload: reloadClassGroup } = useClassGroupDetail(classGroupId);
  const note = useClassGroupNote(classGroupId, noteId, t('classGroup.notes.untitled'), reloadClassGroup);
  const confirm = useConfirmAction(t('classGroup.actionError'));
  const canEdit = classGroup?.canEditNotes ?? false;
  useDocumentTitle(note.doc?.title || t('classGroup.tab.notes'));

  const notesTab = `${classGroupPath(classGroupId)}?tab=notes`;
  const requestDelete = () =>
    confirm.request({
      title: t('classGroup.notes.delete'),
      message: t('classGroup.notes.deleteConfirm'),
      confirmLabel: t('common.delete'),
      tone: 'danger',
      run: async () => {
        await deleteClassGroupNote(classGroupId, noteId);
        navigate(notesTab);
      },
    });
  const doc = note.doc;

  return (
    <PageLayout>
      <Breadcrumbs
        items={[
          { label: t('nav.classGroups'), to: CLASS_GROUPS_PATH },
          { label: classGroup?.name ?? '', to: classGroupPath(classGroupId) },
          { label: t('classGroup.tab.notes'), to: notesTab },
          { label: doc?.title ?? '' },
        ]}
      />
      {doc === null ? (
        note.status === 'error' ? <ErrorState message={t('classGroup.notes.notFound')} /> : <DocumentSkeleton />
      ) : (
        <section className="mx-auto max-w-4xl">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            {canEdit ? <SaveStatusText status={note.status} /> : <span className="text-xs text-neutral-500">{t('classGroup.notes.readOnly')}</span>}
            {canEdit && (
              <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={requestDelete}>
                {t('classGroup.notes.delete')}
              </Button>
            )}
          </div>
          {note.status === 'conflict' && <VersionConflictBanner onTakeRemote={note.takeRemote} onKeepMine={note.keepMine} />}
          <input
            value={doc.title}
            onChange={(e) => note.change({ ...doc, title: e.target.value })}
            readOnly={!canEdit}
            maxLength={CLASS_GROUP_NOTE_TITLE_MAX_LENGTH}
            aria-label={t('classGroup.notes.titleLabel')}
            placeholder={t('classGroup.notes.untitled')}
            className="mb-3 w-full bg-transparent text-2xl font-bold text-white placeholder:text-neutral-600 focus:outline-none"
          />
          <textarea
            onClick={openLinkOnModClick}
            value={doc.content}
            onChange={(e) => note.change({ ...doc, content: e.target.value })}
            readOnly={!canEdit}
            maxLength={CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH}
            aria-label={t('classGroup.notes.contentLabel')}
            placeholder={canEdit ? t('pad.placeholder') : ''}
            className="block min-h-[60vh] w-full resize-y rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-600/50"
          />
        </section>
      )}
      <ConfirmActionDialog state={confirm} />
    </PageLayout>
  );
}
