import Button from '../UI/Button';
import AccountBlockedHero from './AccountBlockedHero';
import AccountBlockedDetails from './AccountBlockedDetails';
import { useAccountBlocked } from './useAccountBlocked';
import { useI18n } from '../../i18n/useI18n';

interface AccountBlockedPageProps {
  // Only filled in the "blocked right at login" case (see Login.tsx):
  // no session cookie exists in that case, this 15 min token is what
  // authenticates the requests below instead (see JwtBlockedAwareStrategy
  // in the backend). When undefined ("blocked in the middle of a session" case,
  // see AccountBlockedGate.tsx), the normal cookie works on its own.
  bearerToken?: string;
  // Short message already available immediately (comes from the very error that
  // triggered this screen), shown while the fetch below loads the
  // full details, so the screen is never blank.
  initialMessage?: string;
}

export default function AccountBlockedPage({
  bearerToken,
  initialMessage,
}: AccountBlockedPageProps) {
  const { t } = useI18n();
  const {
    load,
    message,
    setMessage,
    submitting,
    submitError,
    justSubmittedAt,
    fetchStatus,
    handleSubmit,
    handleLogout,
  } = useAccountBlocked(bearerToken);

  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <AccountBlockedHero load={load} />

      {/* Body: same comfortable reading width as a normal form
          in the app, only now clearly separated from the top
          banner instead of everything squeezed into one centered block. */}
      <div className="flex-1 flex justify-center px-6 py-10">
        <div className="max-w-lg w-full">
          {load.status === 'loading' && (
            <p className="text-center text-neutral-400">
              {initialMessage ?? t('ui.loadingDetails')}
            </p>
          )}

          {load.status === 'error' && (
            <div className="text-center">
              <p className="text-neutral-400 mb-6">
                {initialMessage ??
                  t('ui.yourAccountHasBeenRestricted')}
              </p>
              <div className="flex justify-center gap-3">
                <Button variant="secondary" onClick={fetchStatus}>
                  {t('ui.tryAgain')}
                </Button>
                <Button onClick={handleLogout}>{t('ui.logOut')}</Button>
              </div>
            </div>
          )}

          {load.status === 'loaded' && load.data.status === 'ACTIVE' && (
            <div className="text-center">
              <p className="text-neutral-400 mb-6">
                {t('ui.yourAccountStatusHasChanged')}
              </p>
              <Button onClick={() => window.location.reload()}>{t('ui.reload')}</Button>
            </div>
          )}

          {load.status === 'loaded' && load.data.status !== 'ACTIVE' && (
            <AccountBlockedDetails
              data={load.data}
              message={message}
              setMessage={setMessage}
              submitting={submitting}
              submitError={submitError}
              justSubmittedAt={justSubmittedAt}
              onSubmit={handleSubmit}
              onLogout={handleLogout}
            />
          )}
        </div>
      </div>
    </div>
  );
}
