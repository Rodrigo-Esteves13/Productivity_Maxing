import { useCallback, useEffect, useState } from 'react';
import { getMyAccountStatus, submitAppeal } from '../../api/accountStatusService';
import { logoutRequest } from '../../api/authService';
import { clearUserStorage } from '../../lib/storageKeys';
import { getHttpStatus } from '../../lib/httpError';
import { POLL_MS } from '../../lib/pollIntervals';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';
import type { AccountStatusInfo } from '../../types/models';

export type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; data: AccountStatusInfo };

// Same interval as the poll in AccountStatusWatcher.tsx: this is the "I am
// already on the block screen" side, so a resolved appeal (or the
// suspension/ban being lifted directly) shows up on its own, without needing
// a manual refresh. It is also what makes the countdown below
// advance without needing a second timer just for that.
const STATUS_POLL_INTERVAL_MS = POLL_MS.accountBlockedStatus;

// Minimum characters for an appeal to be sent.
const APPEAL_MIN_LENGTH = 20;

// Account status (with poll), appeal submission and logout.
export function useAccountBlocked(bearerToken: string | undefined) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Overrides what came from the fetch as soon as the submit succeeds,
  // so the screen switches to "pending" without needing a second request.
  const [justSubmittedAt, setJustSubmittedAt] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoad({ status: 'loading' });
    try {
      const data = await getMyAccountStatus(bearerToken);
      setLoad({ status: 'loaded', data });
    } catch {
      setLoad({ status: 'error' });
    }
  }, [bearerToken]);

  // Same request as fetchStatus, but doesn't flash the "Loading
  // details..." state on every tick - used by the background poll below,
  // where the screen already has content on it and a refresh every 30s
  // shouldn't blank it out. Failures are ignored: this is a background
  // refresh, the manual "Try again" path already covers real errors.
  const refreshSilently = useCallback(async () => {
    try {
      const data = await getMyAccountStatus(bearerToken);
      setLoad({ status: 'loaded', data });
    } catch {
      // ignore - next tick tries again
    }
  }, [bearerToken]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // While still restricted, poll in the background so a resolved appeal
  // (or the restriction being lifted outright) shows up on its own
  // instead of requiring a manual reload.
  useVisibleInterval(() => void refreshSilently(), STATUS_POLL_INTERVAL_MS, {
    enabled: load.status === 'loaded' && load.data.status !== 'ACTIVE',
  });

  const handleLogout = async () => {
    try {
      await logoutRequest();
    } catch {
      // The account is already blocked: even if the logout request fails,
      // we continue to /login. There is nothing new here for the user
      // to do about it.
    }
    clearUserStorage();
    window.location.href = '/login';
  };

  const handleSubmit = async () => {
    if (message.trim().length < APPEAL_MIN_LENGTH) {
      setSubmitError(`Please write at least ${APPEAL_MIN_LENGTH} characters explaining your appeal.`);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitAppeal(message.trim(), bearerToken);
      setJustSubmittedAt(result.createdAt);
      // Catches the server up quickly so `data.appeal` reflects the new
      // appeal - see appealState in lib/accountBlocked for why that matters
      // once the background poll starts running.
      refreshSilently();
    } catch (err) {
      const status = getHttpStatus(err);
      const backendMessage = (
        err as { response?: { data?: { message?: string } } }
      )?.response?.data?.message;
      if (status === 409 && backendMessage) {
        setSubmitError(backendMessage);
      } else {
        setSubmitError('Could not submit your appeal. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return {
    load,
    message,
    setMessage,
    submitting,
    submitError,
    justSubmittedAt,
    fetchStatus,
    handleSubmit,
    handleLogout,
  };
}
