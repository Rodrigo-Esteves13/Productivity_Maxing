import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import Button from '../UI/Button';
import Select from '../UI/Select';
import FormError from '../UI/FormError';
import EmptyState from '../UI/EmptyState';
import ErrorState from '../UI/ErrorState';
import LinesSkeleton from '../UI/LinesSkeleton';
import IconButton from '../UI/IconButton';
import ColorDot from '../UI/ColorDot';
import { ChevronDownIcon, XIcon } from '../UI/Icons';
import ConfirmActionDialog from './ConfirmActionDialog';
import { getLinkedEntries, linkArea, unlinkArea } from '../../api/classGroupsService';
import { useClassGroupAction, useClassGroupLinkedAreas } from '../../hooks/useClassGroups';
import { useNotebookAreas } from '../../hooks/useNotebookAreas';
import { useLoadOnce } from '../../hooks/useLoadOnce';
import { useConfirmAction } from '../../hooks/useConfirmAction';
import { useAuth } from '../../context/useAuth';
import { useReloadOnReturn } from '../../hooks/useReloadOnReturn';
import { useI18n } from '../../i18n/useI18n';
import { formatTaskDate } from '../../lib/timeFormat';
import { classGroupLinkedEntryPath } from '../../lib/appLinks';
import { areaColorOf } from '../SharedWithMe/sharedWithMeLabels';
import type { ClassGroupLinkedArea } from '../../types/models';

interface ClassGroupSubjectsTabProps {
  classGroupId: string;
  isRepresentative: boolean;
}

// Cadeiras do caderno que os membros publicaram na classGroup (so leitura; as
// entradas privadas nunca aparecem).
export default function ClassGroupSubjectsTab({ classGroupId, isRepresentative }: ClassGroupSubjectsTabProps) {
  const { t } = useI18n();
  const { user } = useAuth();
  const { data, isLoading, error, reload } = useClassGroupLinkedAreas(classGroupId);
  const confirm = useConfirmAction(t('classGroup.actionError'));
  useReloadOnReturn(reload);

  return (
    <div className="space-y-4">
      <ShareSubjectForm
        classGroupId={classGroupId}
        sharedAreaIds={(data ?? []).filter((link) => link.userId === user?.id).map((link) => link.areaId)}
        onShared={reload}
      />
      {isLoading ? (
        <LinesSkeleton lines={4} />
      ) : error ? (
        <ErrorState message={t('classGroup.loadError')} />
      ) : !data || data.length === 0 ? (
        <EmptyState message={t('classGroup.subjects.none')} />
      ) : (
        <ul className="space-y-2">
          {data.map((link) => (
            <LinkedSubject
              key={link.id}
              classGroupId={classGroupId}
              link={link}
              canUnlink={isRepresentative || link.userId === user?.id}
              onUnlink={() =>
                confirm.request({
                  title: t('classGroup.subjects.unshare'),
                  message: t('classGroup.subjects.unshareConfirm', { name: link.areaName }),
                  confirmLabel: t('classGroup.subjects.unshare'),
                  tone: 'danger',
                  run: async () => {
                    await unlinkArea(classGroupId, link.id);
                    reload();
                  },
                })
              }
            />
          ))}
        </ul>
      )}
      <ConfirmActionDialog state={confirm} />
    </div>
  );
}

interface ShareSubjectFormProps {
  classGroupId: string;
  /** Cadeiras minhas que ja estao partilhadas nesta classGroup. */
  sharedAreaIds: string[];
  onShared: () => void;
}

// Partilhar tudo de uma vez e o caminho principal (as entradas privadas
// ficam sempre escondidas); escolher uma a uma fica como alternativa.
function ShareSubjectForm({ classGroupId, sharedAreaIds, onShared }: ShareSubjectFormProps) {
  const { t } = useI18n();
  const { areas } = useNotebookAreas();
  const [areaId, setAreaId] = useState('');
  const share = useClassGroupAction(linkArea, t('classGroup.actionError'));
  const [isSharingAll, setIsSharingAll] = useState(false);
  const notShared = areas.filter((area) => !sharedAreaIds.includes(area.id));

  const shareAll = async () => {
    setIsSharingAll(true);
    for (const area of notShared) {
      if ((await share.execute(classGroupId, area.id)) === null) break;
    }
    setIsSharingAll(false);
    onShared();
  };

  if (areas.length === 0) {
    return (
      <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-4 text-sm">
        <p className="text-neutral-200">{t('classGroup.subjects.noAreas')}</p>
        <Link to="/notebook" className="mt-2 inline-block font-medium text-violet-400 hover:text-violet-300">
          {t('classGroup.subjects.createArea')}
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if ((await share.execute(classGroupId, areaId)) === null) return;
    setAreaId('');
    onShared();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-violet-500/30 bg-violet-500/5 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={() => void shareAll()} disabled={notShared.length === 0 || isSharingAll}>
          {notShared.length === 0
            ? t('classGroup.subjects.allShared')
            : t('classGroup.subjects.shareAll', { count: notShared.length })}
        </Button>
        <p className="text-xs text-neutral-400">{t('classGroup.subjects.shareAllHint')}</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[12rem] flex-1">
          <Select label={t('classGroup.subjects.shareLabel')} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="">{t('classGroup.subjects.pick')}</option>
            {notShared.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary" disabled={!areaId || share.isBusy}>
          {t('classGroup.subjects.share')}
        </Button>
      </div>
      <p className="text-xs text-neutral-500">{t('classGroup.subjects.hint')}</p>
      {share.error && <FormError message={share.error} />}
    </form>
  );
}

interface LinkedSubjectProps {
  classGroupId: string;
  link: ClassGroupLinkedArea;
  canUnlink: boolean;
  onUnlink: () => void;
}

function LinkedSubject({ classGroupId, link, canUnlink, onUnlink }: LinkedSubjectProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <li className="rounded-lg border border-neutral-800 bg-neutral-900/40">
      <div className="flex items-center gap-2 p-3">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
        >
          <ColorDot color={areaColorOf(link.areaColor)} size="xs" />
          <span className="min-w-0 truncate text-sm font-medium text-white" title={link.areaName}>{link.areaName}</span>
          <span className="shrink-0 text-xs text-neutral-500">
            {link.ownerName ?? t('social.anonymous')} · {t('classGroup.subjects.entryCount', { count: link.entryCount })}
          </span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-violet-500/40 px-2.5 py-0.5 text-xs font-medium text-violet-300">
            {isOpen ? t('classGroup.subjects.hideNotes') : t('classGroup.subjects.viewNotes')}
            <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </span>
        </button>
        {canUnlink && (
          <IconButton label={t('classGroup.subjects.unshare')} tone="danger" onClick={onUnlink}>
            <XIcon className="h-4 w-4" />
          </IconButton>
        )}
      </div>
      {isOpen && <LinkedEntries classGroupId={classGroupId} linkId={link.id} />}
    </li>
  );
}

function LinkedEntries({ classGroupId, linkId }: { classGroupId: string; linkId: string }) {
  const { t } = useI18n();
  const fetcher = useCallback(() => getLinkedEntries(classGroupId, linkId), [classGroupId, linkId]);
  const { data, isLoading, error, reload } = useLoadOnce(fetcher);
  useReloadOnReturn(reload);

  if (isLoading) return <LinesSkeleton lines={2} className="px-3 pb-3" />;
  if (error) return <p className="px-3 pb-3 text-xs text-red-400">{t('classGroup.loadError')}</p>;
  if (!data || data.length === 0) return <EmptyState message={t('classGroup.subjects.noEntries')} variant="inline" />;
  return (
    <ul className="space-y-1 border-t border-neutral-800 p-2">
      {data.map((entry) => (
        <li key={entry.id}>
          <Link
            to={classGroupLinkedEntryPath(classGroupId, linkId, entry.id)}
            className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-neutral-800"
          >
            <span className="min-w-0 truncate text-neutral-200" title={entry.title}>{entry.title}</span>
            <span className="shrink-0 text-xs text-neutral-500">{formatTaskDate(entry.date)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
