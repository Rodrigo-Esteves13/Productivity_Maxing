import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getHttpStatus, HTTP_NOT_FOUND } from '../lib/httpError';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import ActionButton from '../components/UI/ActionButton';
import ErrorState from '../components/UI/ErrorState';
import LinesSkeleton from '../components/UI/LinesSkeleton';
import PersonAvatar from '../components/Social/PersonAvatar';
import useDocumentTitle from '../hooks/useDocumentTitle';
import {
  acceptFriendLink,
  previewFriendLink,
  type FriendLinkParams,
  type FriendLinkPreview,
} from '../api/socialService';
import * as bus from '../lib/bus';
import { friendPath, socialTabPath } from '../lib/appLinks';
import { useFeedback } from '../context/useFeedback';
import { useI18n } from '../i18n/useI18n';

type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

// Whoever opens a friend link sees right away who it is from and whether to be friends. With
// the signed link (shared less than 7 days ago) accepting makes you friends
// with nothing else needed; without a signature a request is sent, as with the code.
export default function FriendLink() {
  const { t } = useI18n();
  useDocumentTitle(t('friendLink.docTitle'));
  const navigate = useNavigate();
  const { notify } = useFeedback();
  const { code = '' } = useParams<{ code: string }>();
  const [search] = useSearchParams();
  const [state, setState] = useState<LoadState>('loading');
  const [preview, setPreview] = useState<FriendLinkPreview | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);

  const expires = Number(search.get('e'));
  const token = search.get('t') ?? undefined;
  const params: FriendLinkParams = {
    friendCode: code,
    ...(Number.isFinite(expires) && expires > 0 && token ? { expires, token } : {}),
  };
  const paramsKey = JSON.stringify(params);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    previewFriendLink(JSON.parse(paramsKey) as FriendLinkParams)
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setState('ready');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState(getHttpStatus(error) === HTTP_NOT_FOUND ? 'not_found' : 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [paramsKey]);

  const name = preview?.person.name ?? t('social.anonymous');

  const accept = async () => {
    if (!preview) return;
    setIsSending(true);
    try {
      const result = await acceptFriendLink(params);
      bus.emit('social:changed');
      if (result.status === 'ACCEPTED') {
        notify(t('friendLink.nowFriends', { name }), 'success');
        navigate(friendPath(preview.person.id));
        return;
      }
      setSent(true);
    } catch {
      notify(t('friendLink.failed'), 'error');
    } finally {
      setIsSending(false);
    }
  };

  const status = preview?.status;

  return (
    <PageLayout>
      <Breadcrumbs
        items={[{ label: t('nav.social'), to: socialTabPath('friends') }, { label: t('friendLink.crumb') }]}
      />
      <PageHeader title={t('friendLink.title')} />

      {state === 'loading' && <LinesSkeleton lines={3} />}
      {state === 'not_found' && <ErrorState message={t('friendLink.notFound')} />}
      {state === 'error' && <ErrorState message={t('friendLink.loadError')} />}

      {state === 'ready' && preview && (
        <section className="max-w-lg rounded-xl border border-neutral-800 bg-neutral-900/50 p-6">
          <div className="flex items-center gap-4">
            <PersonAvatar name={name} avatarUrl={preview.person.avatarUrl} size="lg" />
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold text-white" title={name}>{name}</p>
              <p className="text-sm text-neutral-400">
                {status === 'SELF'
                  ? t('friendLink.self')
                  : status === 'FRIEND'
                    ? t('friendLink.alreadyFriends')
                    : status === 'INCOMING'
                      ? t('friendLink.incoming')
                      : sent || status === 'REQUESTED'
                        ? t('friendLink.requested')
                        : preview.instant
                          ? t('friendLink.invite')
                          : t('friendLink.inviteRequest')}
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {status === 'FRIEND' && (
              <Link
                to={friendPath(preview.person.id)}
                className="text-sm font-medium text-violet-400 hover:text-violet-300 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
              >
                {t('social.friend.open')}
              </Link>
            )}
            {(status === 'NONE' || status === 'INCOMING') && !sent && (
              <ActionButton disabled={isSending} onClick={() => void accept()}>
                {preview.instant || status === 'INCOMING' ? t('friendLink.accept') : t('friendLink.sendRequest')}
              </ActionButton>
            )}
            <Link to={socialTabPath('friends')} className="text-sm text-neutral-400 hover:text-white pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
              {t('friendLink.goToSocial')}
            </Link>
          </div>
          {preview.instant && status === 'NONE' && !sent && (
            <p className="mt-4 text-xs text-neutral-500">{t('friendLink.instantHelp')}</p>
          )}
        </section>
      )}
    </PageLayout>
  );
}
