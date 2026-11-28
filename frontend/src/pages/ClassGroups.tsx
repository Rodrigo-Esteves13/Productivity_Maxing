import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import Card from '../components/UI/Card';
import Button from '../components/UI/Button';
import Input from '../components/UI/Input';
import FormError from '../components/UI/FormError';
import EmptyState from '../components/UI/EmptyState';
import ErrorState from '../components/UI/ErrorState';
import CardGridSkeleton from '../components/UI/CardGridSkeleton';
import ClassGroupRoleBadge from '../components/ClassGroup/ClassGroupRoleBadge';
import ClassGroupInvitesCard from '../components/ClassGroup/ClassGroupInvitesCard';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useCreateClassGroup, useJoinClassGroup, useMyClassGroups } from '../hooks/useClassGroups';
import { useI18n } from '../i18n/useI18n';
import { classGroupPath } from '../lib/appLinks';
import { hasUnseenAnnouncement } from '../lib/classGroupSeen';
import { INVITE_CODE_LENGTH, CLASS_GROUP_NAME_MAX_LENGTH, CLASS_GROUP_DESCRIPTION_MAX_LENGTH } from '../components/ClassGroup/classGroupConfig';

// ClassGroups: mine, create one (I become representative) or join with a code.
// /classes?code=XXXX (invite link) already comes with the code filled in.
export default function ClassGroups() {
  const { t } = useI18n();
  useDocumentTitle(t('nav.classGroups'));
  const { data: classGroups, isLoading, error } = useMyClassGroups();

  return (
    <PageLayout>
      <PageHeader title={t('nav.classGroups')} description={t('classGroup.description')} />
      <ClassGroupInvitesCard />
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <JoinClassGroupCard />
        <CreateClassGroupCard />
      </div>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-neutral-400">{t('classGroup.mine')}</h2>
      {isLoading ? (
        <CardGridSkeleton />
      ) : error ? (
        <ErrorState message={t('classGroup.loadError')} />
      ) : !classGroups || classGroups.length === 0 ? (
        <EmptyState message={t('classGroup.none')} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {classGroups.map((classGroup) => (
            <li key={classGroup.id}>
              <Link
                to={classGroupPath(classGroup.id)}
                className="block h-full rounded-xl border border-neutral-800 bg-neutral-900/50 p-4 transition-colors hover:border-violet-700"
              >
                <div className="mb-1 flex items-start justify-between gap-2">
                  <span className="min-w-0 truncate font-semibold text-white" title={classGroup.name}>{classGroup.name}</span>
                  <ClassGroupRoleBadge role={classGroup.myRole} />
                </div>
                {classGroup.description && <p className="mb-2 line-clamp-2 text-sm text-neutral-400">{classGroup.description}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-neutral-500">{t('classGroup.memberCount', { count: classGroup.memberCount })}</p>
                  {hasUnseenAnnouncement(classGroup.id, classGroup.latestAnnouncementAt) && (
                    <span className="rounded-full bg-violet-600/20 px-2 py-0.5 text-xs text-violet-200">
                      {t('classGroup.announcements.new')}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageLayout>
  );
}

function JoinClassGroupCard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState(() => (params.get('code') ?? '').toUpperCase().slice(0, INVITE_CODE_LENGTH));
  const join = useJoinClassGroup(t('classGroup.join.error'));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const result = await join.execute(code.trim().toUpperCase());
    if (result) navigate(classGroupPath(result.id));
  };

  return (
    <Card>
      <form onSubmit={handleSubmit} className="space-y-3">
        <h2 className="font-semibold text-white">{t('classGroup.join.title')}</h2>
        <Input
          label={t('classGroup.join.code')}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={INVITE_CODE_LENGTH}
          autoComplete="off"
          className="font-mono tracking-widest"
        />
        {join.error && <FormError message={join.error} />}
        <Button type="submit" disabled={join.isBusy || code.trim().length !== INVITE_CODE_LENGTH}>
          {t('classGroup.join.submit')}
        </Button>
      </form>
    </Card>
  );
}

function CreateClassGroupCard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const create = useCreateClassGroup(t('classGroup.create.error'));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const result = await create.execute({ name: name.trim(), description: description.trim() || undefined });
    if (result) navigate(classGroupPath(result.id));
  };

  return (
    <Card>
      <form onSubmit={handleSubmit} className="space-y-3">
        <h2 className="font-semibold text-white">{t('classGroup.create.title')}</h2>
        <Input
          label={t('classGroup.create.name')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={CLASS_GROUP_NAME_MAX_LENGTH}
        />
        <Input
          label={t('classGroup.create.descriptionLabel')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={CLASS_GROUP_DESCRIPTION_MAX_LENGTH}
        />
        <p className="text-xs text-neutral-500">{t('classGroup.create.hint')}</p>
        {create.error && <FormError message={create.error} />}
        <Button type="submit" disabled={create.isBusy || !name.trim()}>
          {t('classGroup.create.submit')}
        </Button>
      </form>
    </Card>
  );
}
