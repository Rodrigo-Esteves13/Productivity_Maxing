import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import ErrorState from '../components/UI/ErrorState';
import EmptyState from '../components/UI/EmptyState';
import CardGridSkeleton from '../components/UI/CardGridSkeleton';
import PersonAvatar from '../components/Social/PersonAvatar';
import { ArrowRightIcon } from '../components/UI/Icons';
import ShareNoteWithFriend from '../components/Social/ShareNoteWithFriend';
import InvitationCard from '../components/SharedWithMe/InvitationCard';
import { ROLE_KEY, areaColorOf } from '../components/SharedWithMe/sharedWithMeLabels';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useFriendHub } from '../hooks/useFriendHub';
import { respondToInvitation } from '../api/notebookShareService';
import { removeGrant, requestNotesAccess } from '../api/socialNotesService';
import { blockUser, removeFriendship } from '../api/socialService';
import type { FriendHub } from '../api/socialHubService';
import { friendNotesPath, notebookEntryPath, sharedNotePath, socialTabPath, classGroupPath, CLASS_GROUPS_PATH } from '../lib/appLinks';
import * as bus from '../lib/bus';
import { useI18n } from '../i18n/useI18n';
import { useFeedback } from '../context/useFeedback';

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
      <div>
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        {hint && <p className="text-xs text-neutral-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function NoteLink({
  to,
  title,
  areaName,
  areaColor,
  badge,
}: {
  to: string;
  title: string;
  areaName: string;
  areaColor: string | null;
  badge: string;
}) {
  return (
    <li>
      <Link
        to={to}
        className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-950/60 px-3 py-2 transition-colors hover:border-violet-700"
      >
        <span className="flex min-w-0 items-center gap-2 text-sm text-neutral-200">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: areaColorOf(areaColor) }} />
          <span className="truncate" title={title}>{title}</span>
          <span className="hidden shrink-0 text-xs text-neutral-500 sm:inline">{areaName}</span>
        </span>
        <span className="shrink-0 text-xs text-neutral-400">{badge}</span>
      </Link>
    </li>
  );
}

// Everything you share with ONE friend, both ways: their notes you
// see, their notebook, your notes they see and your notebook. From here you
// open each note, request access and share a new note.
export default function FriendProfile() {
  const { t, lang } = useI18n();
  const { notify, confirm: confirmDialog } = useFeedback();
  const navigate = useNavigate();
  const { userId } = useParams<{ userId: string }>();
  const { hub, state, reload } = useFriendHub(userId);
  const [isAsking, setIsAsking] = useState(false);
  const name = hub?.friend.name?.trim() || t('social.anonymous');
  useDocumentTitle(hub ? name : t('social.friends'));

  const crumbs = [
    { label: t('nav.social'), to: socialTabPath('friends') },
    { label: hub ? name : t('social.friends') },
  ];

  if (state === 'loading') {
    return (
      <PageLayout>
        <Breadcrumbs items={crumbs} />
        <CardGridSkeleton cards={3} />
      </PageLayout>
    );
  }
  if (state === 'not_friends' || state === 'error' || !hub) {
    return (
      <PageLayout>
        <Breadcrumbs items={crumbs} />
        <ErrorState message={state === 'not_friends' ? t('friend.notFriends') : t('friend.loadError')} />
      </PageLayout>
    );
  }

  const respond = async (requestId: string, accept: boolean) => {
    try {
      const { token } = await respondToInvitation(requestId, accept);
      bus.emit('social:changed');
      void reload();
      return { ok: true, token };
    } catch {
      return { ok: false, token: null };
    }
  };

  const askNotes = async () => {
    setIsAsking(true);
    try {
      await requestNotesAccess(hub.friend.userId);
      void reload();
    } catch {
      notify(t('social.actionError'), 'error');
    } finally {
      setIsAsking(false);
    }
  };

  const dropNotebookGrant = async () => {
    const grantId = hub.theirNotebook.grantId;
    if (!grantId) return;
    const approved = hub.theirNotebook.status === 'APPROVED';
    const ok = await confirmDialog({
      title: t(approved ? 'safeActions.stopViewing.title' : 'safeActions.cancelRequest.title'),
      message: t(approved ? 'safeActions.stopViewing.message' : 'safeActions.cancelRequest.message', { name }),
      confirmLabel: t(approved ? 'safeActions.stopViewing.confirm' : 'safeActions.cancelRequest.confirm'),
      tone: approved ? 'danger' : 'default',
    });
    if (!ok) return;
    try {
      await removeGrant(grantId);
      bus.emit('social:changed');
      notify(t(approved ? 'safeActions.stopViewing.done' : 'safeActions.cancelRequest.done'), 'success');
      void reload();
    } catch {
      notify(t('social.actionError'), 'error');
    }
  };

  const leave = async (action: 'remove' | 'block') => {
    try {
      if (action === 'remove') await removeFriendship(hub.friend.friendshipId);
      else await blockUser(hub.friend.userId);
    } catch {
      notify(t('social.actionError'), 'error');
      return;
    }
    bus.emit('social:changed');
    navigate(socialTabPath('friends'));
  };

  const askLeave = async (action: 'remove' | 'block') => {
    const ok = await confirmDialog({
      title: t(action === 'remove' ? 'ux4social.remove.title' : 'ux4social.block.title', { name }),
      message: t(action === 'remove' ? 'friend.confirmRemove' : 'friend.confirmBlock', { name }),
      confirmLabel: t(action === 'remove' ? 'social.removeConfirm' : 'social.blockConfirm'),
      tone: 'danger',
    });
    if (ok) await leave(action);
  };

  const invitations = hub.sharedWithMe.filter((s) => s.invited);
  const theirNotes = hub.sharedWithMe.filter((s) => !s.invited);

  return (
    <PageLayout>
      <Breadcrumbs items={crumbs} />
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <PersonAvatar name={name} avatarUrl={hub.friend.avatarUrl} size="lg" />
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold text-white" title={name}>{name}</h1>
            <p className="text-sm text-neutral-500">
              {t('social.since', { date: new Date(hub.friend.since).toLocaleDateString(lang) })}
            </p>
          </div>
        </div>
        <ShareNoteWithFriend
          friendId={hub.friend.userId}
          friendName={name}
          alreadySharedIds={hub.sharedByMe.map((s) => s.entryId)}
          onInvited={() => void reload()}
        />
      </header>

      {invitations.length > 0 && (
        <section aria-label={t('sharedWithMe.invite.title')} className="mb-6 space-y-3">
          <h2 className="text-sm font-semibold text-white">{t('sharedWithMe.invite.title')}</h2>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {invitations.map((s) => (
              <li key={s.token}>
                <InvitationCard
                  item={{
                    token: s.token,
                    status: 'PENDING',
                    role: s.role,
                    invited: true,
                    requestId: s.requestId,
                    title: s.title,
                    areaName: s.areaName,
                    areaColor: s.areaColor,
                    ownerName: hub.friend.name,
                    lastActivityAt: hub.friend.since,
                  }}
                  onRespond={respond}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Links the profile to ClassGroups: where you both are (deadlines, notes, timetable). */}
      <section aria-label={t('friend.classes.title')} className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-white">{t('friend.classes.title')}</h2>
        {hub.commonClassGroups.length === 0 ? (
          <p className="text-sm text-neutral-400">
            {t('friend.classes.none', { name })}{' '}
            <Link to={CLASS_GROUPS_PATH} className="font-medium text-violet-400 hover:text-violet-300 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
              {t('friend.classes.open')}
            </Link>
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {hub.commonClassGroups.map((classGroup) => (
              <li key={classGroup.id}>
                <Link
                  to={classGroupPath(classGroup.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-neutral-800 bg-neutral-900 px-3 py-1 text-sm text-neutral-200 transition-colors hover:border-violet-500/60 hover:text-white"
                >
                  {classGroup.name}
                  <ArrowRightIcon className="h-3.5 w-3.5 text-neutral-500" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={t('friend.theirs.title', { name })} hint={t('friend.theirs.hint')}>
          <NotebookAccessRow hub={hub} name={name} isAsking={isAsking} onAsk={() => void askNotes()} onDrop={() => void dropNotebookGrant()} />
          {theirNotes.length === 0 ? (
            <EmptyState message={t('friend.theirs.empty', { name })} />
          ) : (
            <ul className="space-y-1.5">
              {theirNotes.map((s) => (
                <NoteLink
                  key={s.token}
                  to={sharedNotePath(s.token)}
                  title={s.title}
                  areaName={s.areaName}
                  areaColor={s.areaColor}
                  badge={t(ROLE_KEY[s.role])}
                />
              ))}
            </ul>
          )}
        </Section>

        <Section title={t('friend.mine.title', { name })} hint={t('friend.mine.hint')}>
          <MyNotebookRow hub={hub} name={name} />
          {hub.sharedByMe.length === 0 ? (
            <EmptyState message={t('friend.mine.empty', { name })} />
          ) : (
            <ul className="space-y-1.5">
              {hub.sharedByMe.map((s) => (
                <NoteLink
                  key={s.requestId}
                  to={notebookEntryPath(s.entryId, { share: true })}
                  title={s.title}
                  areaName={s.areaName}
                  areaColor={s.areaColor}
                  badge={s.pending ? t('friend.mine.invitePending') : t(ROLE_KEY[s.role])}
                />
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-neutral-800 pt-4 text-sm">
        <button
          type="button"
          onClick={() => void askLeave('remove')}
          className="text-neutral-400 hover:text-red-400 pointer-coarse:min-h-11"
        >
          {t('social.remove')}
        </button>
        <button
          type="button"
          onClick={() => void askLeave('block')}
          className="text-neutral-400 hover:text-red-400 pointer-coarse:min-h-11"
        >
          {t('social.block')}
        </button>
      </div>
    </PageLayout>
  );
}

const DROP_BUTTON_CLASS =
  'min-h-9 rounded-md border border-neutral-700 px-2.5 py-1 text-neutral-200 hover:bg-neutral-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400 pointer-coarse:min-h-11';

// The friend's whole notebook (reading by course): read, request sent or request.
function NotebookAccessRow({
  hub,
  name,
  isAsking,
  onAsk,
  onDrop,
}: {
  hub: FriendHub;
  name: string;
  isAsking: boolean;
  onAsk: () => void;
  onDrop: () => void;
}) {
  const { t } = useI18n();
  const { status, areaCount, grantId } = hub.theirNotebook;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/40 px-3 py-2 text-sm">
      <span className="text-neutral-300">
        {status === 'APPROVED'
          ? t('friend.theirs.notebookOpen', { count: areaCount })
          : status === 'PENDING'
            ? t('friend.theirs.notebookPending', { name })
            : t('friend.theirs.notebookNone', { name })}
      </span>
      {status === 'APPROVED' ? (
        <span className="flex items-center gap-3">
          <Link to={friendNotesPath(hub.friend.userId)} className="font-medium text-violet-400 hover:text-violet-300 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
            {t('social.notes.read')}
          </Link>
          {grantId && (
            <button type="button" onClick={onDrop} className={DROP_BUTTON_CLASS}>
              {t('safeActions.stopViewing.button')}
            </button>
          )}
        </span>
      ) : status === 'PENDING' ? (
        grantId ? (
          <button type="button" onClick={onDrop} className={DROP_BUTTON_CLASS}>
            {t('safeActions.cancelRequest.button')}
          </button>
        ) : null
      ) : status === 'NONE' ? (
        <button
          type="button"
          disabled={isAsking}
          onClick={onAsk}
          className="rounded-md border border-neutral-700 px-2.5 py-1 text-neutral-200 hover:bg-neutral-800 disabled:opacity-50 pointer-coarse:min-h-11"
        >
          {t('social.notes.ask')}
        </button>
      ) : null}
    </div>
  );
}

// Your notebook as seen by the friend: what they can read and where to change it.
function MyNotebookRow({ hub, name }: { hub: FriendHub; name: string }) {
  const { t } = useI18n();
  const { status, areaCount } = hub.myNotebook;
  if (status === 'NONE') {
    return (
      <p className="rounded-lg border border-neutral-800 bg-neutral-950/40 px-3 py-2 text-sm text-neutral-500">
        {t('friend.mine.notebookNone', { name })}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/40 px-3 py-2 text-sm">
      <span className="text-neutral-300">
        {status === 'APPROVED'
          ? t('friend.mine.notebookOpen', { name, count: areaCount })
          : t('friend.mine.notebookPending', { name })}
      </span>
      <Link
        to={socialTabPath(status === 'APPROVED' ? 'mine' : 'requests')}
        className="font-medium text-violet-400 hover:text-violet-300 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
      >
        {status === 'APPROVED' ? t('social.notes.changeAreas') : t('friend.mine.decide')}
      </Link>
    </div>
  );
}
