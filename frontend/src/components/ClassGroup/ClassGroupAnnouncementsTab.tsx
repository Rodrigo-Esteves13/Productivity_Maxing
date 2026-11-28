import { useEffect, useState, type FormEvent } from 'react';
import Button from '../UI/Button';
import Input from '../UI/Input';
import Textarea from '../UI/Textarea';
import FormError from '../UI/FormError';
import EmptyState from '../UI/EmptyState';
import ErrorState from '../UI/ErrorState';
import LinesSkeleton from '../UI/LinesSkeleton';
import IconButton from '../UI/IconButton';
import { TrashIcon } from '../UI/Icons';
import ConfirmActionDialog from './ConfirmActionDialog';
import { createAnnouncement, deleteAnnouncement } from '../../api/classGroupsService';
import { useClassGroupAction, useClassGroupAnnouncements } from '../../hooks/useClassGroups';
import { useConfirmAction } from '../../hooks/useConfirmAction';
import { useReloadOnReturn } from '../../hooks/useReloadOnReturn';
import { useI18n } from '../../i18n/useI18n';
import { formatDateTime } from '../../lib/timeFormat';
import { markAnnouncementsSeen } from '../../lib/classGroupSeen';
import { ANNOUNCEMENT_BODY_MAX_LENGTH, ANNOUNCEMENT_TITLE_MAX_LENGTH } from './classGroupConfig';

interface ClassGroupTabProps {
  classGroupId: string;
  isRepresentative: boolean;
}

// Representative announcements (tests, deadlines, changes). Members only read.
export default function ClassGroupAnnouncementsTab({ classGroupId, isRepresentative }: ClassGroupTabProps) {
  const { t } = useI18n();
  const { data, isLoading, error, reload } = useClassGroupAnnouncements(classGroupId);
  const confirm = useConfirmAction(t('classGroup.actionError'));
  useReloadOnReturn(reload);

  // Opening the announcements counts as "seen" (removes the "new announcement" from the list).
  useEffect(() => {
    if (data) markAnnouncementsSeen(classGroupId);
  }, [data, classGroupId]);

  return (
    <div className="space-y-4">
      {isRepresentative && <NewAnnouncementForm classGroupId={classGroupId} onPosted={reload} />}
      {isLoading ? (
        <LinesSkeleton lines={4} />
      ) : error ? (
        <ErrorState message={t('classGroup.loadError')} />
      ) : !data || data.length === 0 ? (
        <EmptyState message={t('classGroup.announcements.none')} />
      ) : (
        <ul className="space-y-3">
          {data.map((announcement) => (
            <li key={announcement.id} className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
              <div className="mb-1 flex items-start justify-between gap-2">
                <h2 className="font-semibold text-white">{announcement.title}</h2>
                {isRepresentative && (
                  <IconButton
                    label={t('classGroup.announcements.delete')}
                    tone="danger"
                    onClick={() =>
                      confirm.request({
                        title: t('classGroup.announcements.delete'),
                        message: t('classGroup.announcements.deleteConfirm'),
                        confirmLabel: t('common.delete'),
                        tone: 'danger',
                        run: async () => {
                          await deleteAnnouncement(classGroupId, announcement.id);
                          reload();
                        },
                      })
                    }
                  >
                    <TrashIcon className="h-4 w-4" />
                  </IconButton>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words text-sm text-neutral-300">{announcement.body}</p>
              <p className="mt-2 text-xs text-neutral-500">
                {announcement.authorName ?? t('social.anonymous')} · {formatDateTime(announcement.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <ConfirmActionDialog state={confirm} />
    </div>
  );
}

function NewAnnouncementForm({ classGroupId, onPosted }: { classGroupId: string; onPosted: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const post = useClassGroupAction(createAnnouncement, t('classGroup.actionError'));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await post.execute(classGroupId, { title: title.trim(), body: body.trim() });
    if (ok === null) return;
    setTitle('');
    setBody('');
    onPosted();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900/30 p-4">
      <Input
        label={t('classGroup.announcements.titleLabel')}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={ANNOUNCEMENT_TITLE_MAX_LENGTH}
      />
      <Textarea
        label={t('classGroup.announcements.bodyLabel')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={ANNOUNCEMENT_BODY_MAX_LENGTH}
        rows={3}
      />
      <p className="text-xs text-neutral-500">{t('classGroup.announcements.pushHint')}</p>
      {post.error && <FormError message={post.error} />}
      <Button type="submit" disabled={post.isBusy || !title.trim() || !body.trim()}>
        {t('classGroup.announcements.post')}
      </Button>
    </form>
  );
}
