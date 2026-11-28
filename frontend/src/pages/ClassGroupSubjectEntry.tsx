import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import DocumentSkeleton from '../components/UI/DocumentSkeleton';
import ErrorState from '../components/UI/ErrorState';
import SharedNotebookEntryView from '../components/Notebook/shared/SharedNotebookEntryView';
import { getLinkedEntry } from '../api/classGroupsService';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useLoadOnce } from '../hooks/useLoadOnce';
import { useClassGroupDetail } from '../hooks/useClassGroups';
import { useI18n } from '../i18n/useI18n';
import { CLASS_GROUPS_PATH, classGroupPath } from '../lib/appLinks';

// Entrada do caderno de um colega, de uma cadeira publicada na classGroup. So
// leitura, com a mesma vista das notas partilhadas por amigos.
export default function ClassGroupSubjectEntry() {
  const { t } = useI18n();
  const { classGroupId = '', linkId = '', entryId = '' } = useParams<{ classGroupId: string; linkId: string; entryId: string }>();
  const { data: classGroup } = useClassGroupDetail(classGroupId);
  const fetcher = useCallback(() => getLinkedEntry(classGroupId, linkId, entryId), [classGroupId, linkId, entryId]);
  const { data, isLoading, error } = useLoadOnce(fetcher);
  useDocumentTitle(data?.entry.title ?? t('classGroup.tab.subjects'));

  return (
    <PageLayout>
      <div className="mx-auto max-w-3xl">
        <Breadcrumbs
          items={[
            { label: t('nav.classGroups'), to: CLASS_GROUPS_PATH },
            { label: classGroup?.name ?? '', to: classGroupPath(classGroupId) },
            { label: t('classGroup.tab.subjects'), to: `${classGroupPath(classGroupId)}?tab=subjects` },
            { label: data?.entry.title ?? '' },
          ]}
        />
        {data?.ownerName && <p className="mb-2 text-xs text-neutral-500">{t('classGroup.subjects.by', { name: data.ownerName })}</p>}
      </div>
      {isLoading ? (
        <DocumentSkeleton />
      ) : error || !data ? (
        <ErrorState message={t('classGroup.subjects.entryNotFound')} />
      ) : (
        <SharedNotebookEntryView entry={data.entry} token="" role="VIEWER" hasPendingProposal={false} onChanged={() => undefined} />
      )}
    </PageLayout>
  );
}
