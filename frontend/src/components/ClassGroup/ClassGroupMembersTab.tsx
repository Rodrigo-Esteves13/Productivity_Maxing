import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../UI/Button';
import Input from '../UI/Input';
import FormError from '../UI/FormError';
import ToggleRow from '../UI/ToggleRow';
import CopyButton from '../UI/CopyButton';
import PersonAvatar from '../Social/PersonAvatar';
import ClassGroupRoleBadge from './ClassGroupRoleBadge';
import ConfirmActionDialog from './ConfirmActionDialog';
import ClassGroupDirectInvite from './ClassGroupDirectInvite';
import {
  deleteClassGroup,
  leaveClassGroup,
  regenerateInviteCode,
  removeClassGroupMember,
  transferRepresentative,
  updateClassGroup,
} from '../../api/classGroupsService';
import { useClassGroupAction } from '../../hooks/useClassGroups';
import { useConfirmAction } from '../../hooks/useConfirmAction';
import { useAuth } from '../../context/useAuth';
import { useI18n } from '../../i18n/useI18n';
import { CLASS_GROUPS_PATH, friendPath, socialTabPath } from '../../lib/appLinks';
import { sendClassmateFriendRequest } from '../../api/socialService';
import * as bus from '../../lib/bus';
import { useFeedback } from '../../context/useFeedback';
import type { ClassGroupDetail, ClassGroupMember } from '../../types/models';
import { CLASS_GROUP_DESCRIPTION_MAX_LENGTH, CLASS_GROUP_NAME_MAX_LENGTH, classGroupInviteLink } from './classGroupConfig';

interface ClassGroupMembersTabProps {
  classGroup: ClassGroupDetail;
  onChanged: () => void;
}

// Membros, convite e (para o representative) definicoes da classGroup.
export default function ClassGroupMembersTab({ classGroup, onChanged }: ClassGroupMembersTabProps) {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirmAction(t('classGroup.actionError'));
  const isRepresentative = classGroup.myRole === 'REPRESENTATIVE';

  const requestLeave = () =>
    confirm.request({
      title: t('classGroup.leave'),
      message: t(classGroup.members.length === 1 ? 'classGroup.leaveLastConfirm' : 'classGroup.leaveConfirm', { name: classGroup.name }),
      confirmLabel: t('classGroup.leave'),
      tone: 'danger',
      run: async () => {
        await leaveClassGroup(classGroup.id);
        navigate(CLASS_GROUPS_PATH);
      },
    });

  return (
    <div className="space-y-6">
      <InviteSection classGroup={classGroup} onChanged={onChanged} />

      <section>
        <h2 className="mb-2 text-sm font-semibold text-neutral-300">
          {t('classGroup.memberCount', { count: classGroup.members.length })}
        </h2>
        <ul className="divide-y divide-neutral-800 rounded-xl border border-neutral-800">
          {classGroup.members.map((member) => {
            const name = member.name ?? t('social.anonymous');
            const isMe = member.userId === user?.id;
            return (
              <li key={member.userId} className="flex flex-wrap items-center gap-3 p-3">
                <PersonAvatar name={name} avatarUrl={member.avatarUrl} size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm text-neutral-200" title={name}>
                  {name}
                  {isMe && <span className="ml-1 text-neutral-500">({t('classGroup.you')})</span>}
                </span>
                <ClassGroupRoleBadge role={member.role} />
                {!isMe && <ClassmateFriendAction classGroupId={classGroup.id} member={member} onChanged={onChanged} />}
                {isRepresentative && !isMe && (
                  <span className="flex gap-2">
                    <Button
                      variant="secondary"
                      className="px-2.5 py-1 text-xs"
                      onClick={() =>
                        confirm.request({
                          title: t('classGroup.makeRepresentative'),
                          message: t('classGroup.makeRepresentativeConfirm', { name }),
                          confirmLabel: t('classGroup.makeRepresentative'),
                          tone: 'default',
                          run: async () => {
                            await transferRepresentative(classGroup.id, member.userId);
                            onChanged();
                          },
                        })
                      }
                    >
                      {t('classGroup.makeRepresentative')}
                    </Button>
                    <Button
                      variant="secondary"
                      className="px-2.5 py-1 text-xs"
                      onClick={() =>
                        confirm.request({
                          title: t('classGroup.removeMember'),
                          message: t('classGroup.removeMemberConfirm', { name }),
                          confirmLabel: t('classGroup.removeMember'),
                          tone: 'danger',
                          run: async () => {
                            await removeClassGroupMember(classGroup.id, member.userId);
                            onChanged();
                          },
                        })
                      }
                    >
                      {t('classGroup.removeMember')}
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {isRepresentative && <SettingsSection classGroup={classGroup} onChanged={onChanged} />}

      <section className="flex flex-wrap gap-2 border-t border-neutral-800 pt-4">
        <Button variant="secondary" onClick={requestLeave}>
          {t('classGroup.leave')}
        </Button>
        {isRepresentative && (
          <Button
            variant="danger"
            onClick={() =>
              confirm.request({
                title: t('classGroup.delete'),
                message: t('classGroup.deleteConfirm', { name: classGroup.name }),
                confirmLabel: t('common.delete'),
                tone: 'danger',
                run: async () => {
                  await deleteClassGroup(classGroup.id);
                  navigate(CLASS_GROUPS_PATH);
                },
              })
            }
          >
            {t('classGroup.delete')}
          </Button>
        )}
      </section>
      <ConfirmActionDialog state={confirm} />
    </div>
  );
}

// Liga os Membros ao Social: abrir o perfil de um amigo, ou adicionar um
// colega sem precisar do codigo de amigo (estao na mesma classGroup).
function ClassmateFriendAction({
  classGroupId,
  member,
  onChanged,
}: {
  classGroupId: string;
  member: ClassGroupMember;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const { notify } = useFeedback();
  const [busy, setBusy] = useState(false);
  const link = 'text-xs font-medium text-violet-400 hover:text-violet-300';

  if (member.friendStatus === 'FRIEND') {
    return (
      <Link to={friendPath(member.userId)} className={link}>
        {t('classGroup.members.friendProfile')}
      </Link>
    );
  }
  if (member.friendStatus === 'REQUESTED') {
    return <span className="text-xs text-neutral-500">{t('classGroup.members.requestSent')}</span>;
  }
  if (member.friendStatus === 'INCOMING') {
    return (
      <Link to={socialTabPath('requests')} className={link}>
        {t('classGroup.members.answerRequest')}
      </Link>
    );
  }
  if (member.friendStatus === 'BLOCKED') return null;

  const add = async () => {
    setBusy(true);
    try {
      const result = await sendClassmateFriendRequest(classGroupId, member.userId);
      notify(t(result.status === 'ACCEPTED' ? 'classGroup.members.nowFriends' : 'classGroup.members.requestSentToast'), 'success');
      bus.emit('social:changed');
      onChanged();
    } catch {
      notify(t('classGroup.actionError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="secondary" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => void add()}>
      {t('classGroup.members.addFriend')}
    </Button>
  );
}

function InviteSection({ classGroup, onChanged }: ClassGroupMembersTabProps) {
  const { t } = useI18n();
  const regenerate = useClassGroupAction(regenerateInviteCode, t('classGroup.actionError'));

  return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-900/30 p-4">
      <h2 className="mb-1 text-sm font-semibold text-neutral-300">{t('classGroup.invite.title')}</h2>
      <p className="mb-3 text-xs text-neutral-500">{t('classGroup.invite.hint')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-md bg-neutral-950 px-3 py-1.5 font-mono text-lg tracking-widest text-white">
          {classGroup.inviteCode}
        </span>
        <CopyButton text={classGroup.inviteCode} label={t('classGroup.invite.copyCode')} />
        <CopyButton text={classGroupInviteLink(classGroup.inviteCode)} label={t('classGroup.invite.copyLink')} />
        {classGroup.myRole === 'REPRESENTATIVE' && (
          <Button
            variant="secondary"
            className="px-2.5 py-1 text-xs"
            disabled={regenerate.isBusy}
            onClick={async () => {
              if (await regenerate.execute(classGroup.id)) onChanged();
            }}
          >
            {t('classGroup.invite.regenerate')}
          </Button>
        )}
      </div>
      {regenerate.error && <FormError message={regenerate.error} />}
      <ClassGroupDirectInvite classGroup={classGroup} />
    </section>
  );
}

function SettingsSection({ classGroup, onChanged }: ClassGroupMembersTabProps) {
  const { t } = useI18n();
  const [name, setName] = useState(classGroup.name);
  const [description, setDescription] = useState(classGroup.description ?? '');
  const save = useClassGroupAction(updateClassGroup, t('classGroup.actionError'));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (await save.execute(classGroup.id, { name: name.trim(), description: description.trim() })) onChanged();
  };

  const toggleEditing = async (value: boolean) => {
    if (await save.execute(classGroup.id, { membersCanEditNotes: value })) onChanged();
  };

  return (
    <section className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900/30 p-4">
      <h2 className="text-sm font-semibold text-neutral-300">{t('classGroup.settings.title')}</h2>
      <form onSubmit={handleSubmit} className="space-y-3">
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
        <Button type="submit" disabled={save.isBusy || !name.trim()}>
          {t('common.save')}
        </Button>
      </form>
      <ToggleRow
        label={t('classGroup.settings.membersCanEdit')}
        description={t('classGroup.settings.membersCanEditHelp')}
        checked={classGroup.membersCanEditNotes}
        disabled={save.isBusy}
        onChange={(value) => void toggleEditing(value)}
      />
      {save.error && <FormError message={save.error} />}
    </section>
  );
}
