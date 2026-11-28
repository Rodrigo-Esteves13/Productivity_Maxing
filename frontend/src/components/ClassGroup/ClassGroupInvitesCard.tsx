import { useNavigate } from 'react-router-dom';
import Card from '../UI/Card';
import Button from '../UI/Button';
import FormError from '../UI/FormError';
import { acceptClassGroupInvite, declineClassGroupInvite } from '../../api/classGroupsService';
import { useClassGroupAction, useClassGroupInvites } from '../../hooks/useClassGroups';
import { useI18n } from '../../i18n/useI18n';
import { classGroupPath } from '../../lib/appLinks';
import { formatDateTime } from '../../lib/timeFormat';

// Pending direct invites. Only appears when there is one.
export default function ClassGroupInvitesCard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { data: invites, reload } = useClassGroupInvites();
  const accept = useClassGroupAction(acceptClassGroupInvite, t('classGroup.actionError'));
  const decline = useClassGroupAction(declineClassGroupInvite, t('classGroup.actionError'));
  const isBusy = accept.isBusy || decline.isBusy;

  if (!invites || invites.length === 0) return null;

  return (
    <Card className="mb-6">
      <h2 className="mb-3 font-semibold text-white">{t('classGroup.invites.title')}</h2>
      <ul className="divide-y divide-neutral-800">
        {invites.map((invite) => (
          <li key={invite.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-white" title={invite.classGroupName}>{invite.classGroupName}</p>
              <p className="text-xs text-neutral-500">
                {t('classGroup.invites.from', { name: invite.invitedByName ?? t('ui.unknown') })}
                {' · '}
                {t('classGroup.memberCount', { count: invite.memberCount })}
                {' · '}
                {formatDateTime(invite.createdAt)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={isBusy}
                onClick={async () => {
                  if ((await decline.execute(invite.id)) !== null) reload();
                }}
              >
                {t('classGroup.invites.decline')}
              </Button>
              <Button
                size="sm"
                disabled={isBusy}
                onClick={async () => {
                  const joined = await accept.execute(invite.id);
                  if (joined) navigate(classGroupPath(joined.id));
                }}
              >
                {t('classGroup.invites.accept')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {(accept.error || decline.error) && <FormError message={accept.error || decline.error} />}
    </Card>
  );
}
