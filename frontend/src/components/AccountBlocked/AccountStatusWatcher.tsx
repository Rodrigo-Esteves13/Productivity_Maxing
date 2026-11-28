import { useCallback } from 'react';
import { useAuth } from '../../context/useAuth';
import { getMyAccountStatus } from '../../api/accountStatusService';
import { ACCOUNT_BLOCKED_EVENT } from '../../lib/accountBlockedEvents';
import { useVisibleInterval } from '../../hooks/useVisibleInterval';

// Same order of magnitude as useHealthCheck.ts (30s), no need to be
// more aggressive than that.
const STATUS_POLL_INTERVAL_MS = 30000;

// ACCOUNT_BLOCKED_EVENT (see AccountBlockedGate) only fires when ANOTHER
// request happens to be rejected: an idle tab (no navigation, no
// background fetches) could go a long time without noticing a ban/suspension.
// This poll catches it directly.
//
// It lives inside AuthProvider on purpose: only runs with a session. Before, it
// also ran without a session, and the 401 of /account-status/me went through the
// api/client.ts interceptor, which sends to /login: a visitor on a public
// page was taken to login after 30s. Only runs with the tab
// visible (see useVisibleInterval).
export default function AccountStatusWatcher(): null {
  const { isAuthenticated } = useAuth();

  const check = useCallback(() => {
    getMyAccountStatus()
      .then((status) => {
        if (status.status !== 'ACTIVE') window.dispatchEvent(new CustomEvent(ACCOUNT_BLOCKED_EVENT));
      })
      .catch(() => {
        // Temporary network error: the next tick tries again.
      });
  }, []);

  useVisibleInterval(check, STATUS_POLL_INTERVAL_MS, { enabled: isAuthenticated });
  return null;
}
