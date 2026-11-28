import { Link, useNavigate } from 'react-router-dom';
import Button from '../UI/Button';
import FormError from '../UI/FormError';
import EmptyState from '../UI/EmptyState';
import ErrorState from '../UI/ErrorState';
import LinesSkeleton from '../UI/LinesSkeleton';
import { PlusIcon } from '../UI/Icons';
import { createClassGroupNote } from '../../api/classGroupsService';
import { useClassGroupAction, useClassGroupNotes } from '../../hooks/useClassGroups';
import { useReloadOnReturn } from '../../hooks/useReloadOnReturn';
import { useI18n } from '../../i18n/useI18n';
import { formatDateTime } from '../../lib/timeFormat';
import { classGroupNotePath } from '../../lib/appLinks';

interface ClassGroupNotesTabProps {
  classGroupId: string;
  canEdit: boolean;
}

// Notas da classGroup: qualquer membro le; criar/editar depende da definicao do
// representative (canEdit).
export default function ClassGroupNotesTab({ classGroupId, canEdit }: ClassGroupNotesTabProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { data, isLoading, error, reload } = useClassGroupNotes(classGroupId);
  useReloadOnReturn(reload);
  const create = useClassGroupAction(createClassGroupNote, t('classGroup.actionError'));

  const handleCreate = async () => {
    const note = await create.execute(classGroupId, t('classGroup.notes.untitled'));
    if (note) navigate(classGroupNotePath(classGroupId, note.id));
  };

  return (
    <div className="space-y-3">
      {canEdit ? (
        <Button onClick={() => void handleCreate()} disabled={create.isBusy} className="inline-flex items-center gap-1.5">
          <PlusIcon className="h-4 w-4" />
          {t('classGroup.notes.new')}
        </Button>
      ) : (
        <p className="text-xs text-neutral-500">{t('classGroup.notes.readOnly')}</p>
      )}
      {create.error && <FormError message={create.error} />}
      {isLoading ? (
        <LinesSkeleton lines={4} />
      ) : error ? (
        <ErrorState message={t('classGroup.loadError')} />
      ) : !data || data.length === 0 ? (
        <EmptyState message={t('classGroup.notes.none')} />
      ) : (
        <ul className="space-y-2">
          {data.map((note) => (
            <li key={note.id}>
              <Link
                to={classGroupNotePath(classGroupId, note.id)}
                className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-900/40 p-3 hover:border-neutral-700"
              >
                <span className="min-w-0 truncate text-sm font-medium text-white" title={note.title}>{note.title}</span>
                <span className="shrink-0 text-xs text-neutral-500">
                  {note.updatedByName ?? t('social.anonymous')} · {formatDateTime(note.updatedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
