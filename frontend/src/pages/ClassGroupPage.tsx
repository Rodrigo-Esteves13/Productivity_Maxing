import { useParams, useSearchParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import TabBar from '../components/UI/TabBar';
import ErrorState from '../components/UI/ErrorState';
import PageHeaderSkeleton from '../components/UI/PageHeaderSkeleton';
import ClassGroupRoleBadge from '../components/ClassGroup/ClassGroupRoleBadge';
import ClassGroupAnnouncementsTab from '../components/ClassGroup/ClassGroupAnnouncementsTab';
import ClassGroupNotesTab from '../components/ClassGroup/ClassGroupNotesTab';
import ClassGroupFilesTab from '../components/ClassGroup/ClassGroupFilesTab';
import ClassGroupSubjectsTab from '../components/ClassGroup/ClassGroupSubjectsTab';
import ClassGroupMembersTab from '../components/ClassGroup/ClassGroupMembersTab';
import ClassGroupPacksTab from '../components/ClassGroup/ClassGroupPacksTab';
import ClassGroupScheduleTab from '../components/ClassGroup/ClassGroupScheduleTab';
import ClassGroupProgramsTab from '../components/ClassGroup/ClassGroupProgramsTab';
import ClassGroupDeadlinesTab from '../components/ClassGroup/ClassGroupDeadlinesTab';
import KeepAlivePanels from '../components/UI/KeepAlivePanels';
import { CLASS_GROUP_TABS, CLASS_GROUP_TAB_LABEL_KEY, isClassGroupTab, type ClassGroupTab } from '../components/ClassGroup/classGroupConfig';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useClassGroupDetail } from '../hooks/useClassGroups';
import { useI18n } from '../i18n/useI18n';
import { CLASS_GROUPS_PATH, classGroupPath } from '../lib/appLinks';
import type { ClassGroupDetail } from '../types/models';

const TAB_PARAM = 'tab';
const DEFAULT_TAB: ClassGroupTab = 'announcements';

function renderTab(tab: ClassGroupTab, classGroup: ClassGroupDetail, reload: () => void) {
  const isRepresentative = classGroup.myRole === 'REPRESENTATIVE';
  switch (tab) {
    case 'announcements':
      return <ClassGroupAnnouncementsTab classGroupId={classGroup.id} isRepresentative={isRepresentative} />;
    case 'deadlines':
      return <ClassGroupDeadlinesTab classGroupId={classGroup.id} isRepresentative={isRepresentative} />;
    case 'programs':
      return <ClassGroupProgramsTab classGroupId={classGroup.id} isRepresentative={isRepresentative} />;
    case 'schedule':
      return <ClassGroupScheduleTab classGroupId={classGroup.id} />;
    case 'packs':
      return <ClassGroupPacksTab classGroupId={classGroup.id} isRepresentative={isRepresentative} />;
    case 'notes':
      return <ClassGroupNotesTab classGroupId={classGroup.id} canEdit={classGroup.canEditNotes} />;
    case 'files':
      return <ClassGroupFilesTab classGroupId={classGroup.id} isRepresentative={isRepresentative} />;
    case 'subjects':
      return <ClassGroupSubjectsTab classGroupId={classGroup.id} isRepresentative={isRepresentative} />;
    case 'members':
      // Sem pedidos proprios; a key volta a preencher o formulario das definicoes.
      return <ClassGroupMembersTab key={classGroup.name} classGroup={classGroup} onChanged={reload} />;
  }
}

// Uma classGroup: avisos, notas, ficheiros, cadeiras partilhadas e membros.
// O separador vive no URL (?tab=) para os links e o botao Voltar.
export default function ClassGroupPage() {
  const { t } = useI18n();
  const { classGroupId = '' } = useParams<{ classGroupId: string }>();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get(TAB_PARAM);
  const tab: ClassGroupTab = isClassGroupTab(tabParam) ? tabParam : DEFAULT_TAB;
  const { data: classGroup, isLoading, error, reload } = useClassGroupDetail(classGroupId);
  useDocumentTitle(classGroup?.name ?? t('nav.classGroups'));

  const setTab = (next: ClassGroupTab) => setParams({ [TAB_PARAM]: next }, { replace: true });

  return (
    <PageLayout>
      <Breadcrumbs
        items={[
          { label: t('nav.classGroups'), to: CLASS_GROUPS_PATH },
          { label: classGroup?.name ?? '', to: classGroup ? classGroupPath(classGroup.id) : undefined },
          { label: t(CLASS_GROUP_TAB_LABEL_KEY[tab]) },
        ]}
      />
      {isLoading ? (
        <PageHeaderSkeleton />
      ) : error || !classGroup ? (
        <ErrorState message={t('classGroup.notFound')} />
      ) : (
        <>
          <PageHeader
            title={classGroup.name}
            description={classGroup.description ?? undefined}
            action={<ClassGroupRoleBadge role={classGroup.myRole} />}
          />
          <TabBar
            items={CLASS_GROUP_TABS.map((value) => ({ value, label: t(CLASS_GROUP_TAB_LABEL_KEY[value]) }))}
            value={tab}
            onChange={setTab}
            label={t('classGroup.tabsLabel')}
            className="mb-4"
          />
          {/* Separadores ja abertos ficam montados (F-15): voltar a um nao
              mostra o esqueleto outra vez. */}
          <KeepAlivePanels key={classGroup.id} active={tab} render={(value) => renderTab(value, classGroup, reload)} />
        </>
      )}
    </PageLayout>
  );
}
