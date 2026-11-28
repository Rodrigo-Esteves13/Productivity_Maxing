import { useMemo, useState, type FormEvent } from 'react';
import Button from '../UI/Button';
import Input from '../UI/Input';
import Select from '../UI/Select';
import FormError from '../UI/FormError';
import { inviteToClassGroup } from '../../api/classGroupsService';
import { getSocialOverview } from '../../api/socialService';
import { useLoadOnce } from '../../hooks/useLoadOnce';
import { useClassGroupAction } from '../../hooks/useClassGroups';
import { useAuth } from '../../context/useAuth';
import { useFeedback } from '../../context/useFeedback';
import { useI18n } from '../../i18n/useI18n';
import type { ClassGroupDetail } from '../../types/models';

interface ClassGroupDirectInviteProps {
  classGroup: ClassGroupDetail;
}

// Convidar um amigo (qualquer membro) ou, sendo admin, qualquer conta por
// email. O convite fica pendente na pagina das classGroups da pessoa.
export default function ClassGroupDirectInvite({ classGroup }: ClassGroupDirectInviteProps) {
  const { t } = useI18n();
  const { user } = useAuth();
  const { notify } = useFeedback();
  const isAdmin = user?.role === 'ADMIN';
  const { data: social } = useLoadOnce(getSocialOverview);
  const invite = useClassGroupAction(inviteToClassGroup, t('classGroup.actionError'));
  const [friendId, setFriendId] = useState('');
  const [email, setEmail] = useState('');

  // Amigos que ainda nao estao na classGroup.
  const candidates = useMemo(() => {
    const memberIds = new Set(classGroup.members.map((m) => m.userId));
    return (social?.friends ?? []).filter((f) => !memberIds.has(f.userId));
  }, [social, classGroup.members]);

  const send = async (input: { userId?: string; email?: string }) => {
    if ((await invite.execute(classGroup.id, input)) !== null) {
      notify(t('classGroup.directInvite.sent'), 'success');
      setFriendId('');
      setEmail('');
    }
  };

  const submitFriend = (e: FormEvent) => {
    e.preventDefault();
    if (friendId) void send({ userId: friendId });
  };

  const submitEmail = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim()) void send({ email: email.trim() });
  };

  return (
    <div className="mt-4 space-y-3 border-t border-neutral-800 pt-4">
      <h4 className="text-sm font-semibold text-neutral-300">{t('classGroup.directInvite.title')}</h4>
      {candidates.length === 0 ? (
        <p className="text-xs text-neutral-500">{t('classGroup.directInvite.noFriends')}</p>
      ) : (
        <form onSubmit={submitFriend} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Select
              aria-label={t('classGroup.directInvite.pickFriend')}
              value={friendId}
              onChange={(e) => setFriendId(e.target.value)}
            >
              <option value="">{t('classGroup.directInvite.pickFriend')}</option>
              {candidates.map((f) => (
                <option key={f.userId} value={f.userId}>
                  {f.name ?? t('ui.unknown')}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" size="sm" disabled={!friendId || invite.isBusy}>
            {t('classGroup.directInvite.send')}
          </Button>
        </form>
      )}
      {isAdmin && (
        <form onSubmit={submitEmail} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('classGroup.directInvite.adminEmail')}
              aria-label={t('classGroup.directInvite.adminEmail')}
            />
          </div>
          <Button type="submit" size="sm" variant="secondary" disabled={!email.trim() || invite.isBusy}>
            {t('classGroup.directInvite.send')}
          </Button>
        </form>
      )}
      {invite.error && <FormError message={invite.error} />}
    </div>
  );
}
