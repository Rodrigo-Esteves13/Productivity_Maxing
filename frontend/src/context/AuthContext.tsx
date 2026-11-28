import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { getUserProfile } from '../api/userService';
import { fetchCsrfToken, logoutRequest } from '../api/authService';
import { setCsrfToken, setSessionUserId } from '../api/csrfStore';
import { clearQueryCache, setQueryCacheOwner } from '../api/queryCache';
import { unsubscribeThisDevice } from '../hooks/usePushNotifications';
import { clearPushPromptAnswered } from '../pwa/pushPromptStorage';
import { resetCalendarStatus } from '../hooks/useCalendarStatus';
import { clearRecents } from '../lib/paletteRecents';
import { claimUserStorage, clearUserStorage } from '../lib/storageKeys';
import { runSessionResets } from '../lib/sessionReset';
import type { User } from '../types/models';
import { AuthContext } from './auth-context';

const SESSION_CHECK_RETRIES = 3;
const SESSION_CHECK_RETRY_MS = 1000;
const TRANSIENT_STATUS_MIN = 500;
const HTTP_TOO_MANY_REQUESTS = 429;

function isTransientError(err: unknown): boolean {
  const status = (err as { response?: { status?: number } })?.response?.status;
  return status === undefined ? (err as { code?: string })?.code !== undefined : status >= TRANSIENT_STATUS_MIN || status === HTTP_TOO_MANY_REQUESTS;
}

// Transient failure (network still waking up after the tab/PC was
// suspended, 429, 5xx): the session may be valid, so it tries again.
// A 401/definitive error, or a check that is no longer the current one,
// propagates.
async function withTransientRetry<T>(fn: () => Promise<T>, isCurrent: () => boolean): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransientError(err) || attempt >= SESSION_CHECK_RETRIES || !isCurrent()) throw err;
      await new Promise((resolve) => setTimeout(resolve, SESSION_CHECK_RETRY_MS * (attempt + 1)));
    }
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // There is nothing left to read synchronously (the session cookie is
  // HttpOnly, thus invisible to JS), so the initial state starts as
  // "loading" and only resolves after the call to /auth/csrf in the
  // useEffect below.
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);

  // Real user data (name, avatar, role, etc.), shared across the whole app
  // (Navbar, Profile, ...) so that we do not keep repeating fetches.
  const [user, setUser] = useState<User | null>(null);
  const [isLoadingUser, setIsLoadingUser] = useState<boolean>(false);
  // Read on logout without putting it in the deps (logout must stay stable).
  const userIdRef = useRef<string | null>(null);
  useEffect(() => {
    userIdRef.current = user?.id ?? null;
    // The HTTP client uses it to not retry requests on another account (F-05).
    setSessionUserId(user?.id ?? null);
    // Another user (or none): the GET cache of the previous one is thrown away.
    setQueryCacheOwner(user?.id ?? null);
    // Another account in this browser: does not inherit recents or drafts (F-52).
    if (user?.id) claimUserStorage(user.id);
  }, [user]);

  const isAuthenticatedRef = useRef(false);
  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);
  // Each session check (and each login/logout) gets a new generation; the
  // result of an older check is ignored.
  const generationRef = useRef(0);
  // Check in progress: a recheck while it is retrying reuses it.
  const inFlightCheckRef = useRef<Promise<void> | null>(null);

  // Profile with the same transient retries as the session. A persisting
  // 5xx does not erase the already known user; a definitive error (401...)
  // does (the global interceptor handles the logout).
  const loadProfile = useCallback(async (isCurrent: () => boolean) => {
    setIsLoadingUser(true);
    try {
      const data = await withTransientRetry(getUserProfile, isCurrent);
      if (!isCurrent()) return;
      // Before the user reaches the children: their effects run before the
      // provider effect, and they must no longer pick up data from another
      // account.
      setQueryCacheOwner(data.id);
      claimUserStorage(data.id);
      setUser(data);
    } catch (err) {
      if (!isCurrent()) return;
      console.error('Failed to load user profile:', err);
      if (!isTransientError(err)) setUser(null);
    } finally {
      if (isCurrent()) setIsLoadingUser(false);
    }
  }, []);

  // Ignored if there is a login/logout or a new check in the meantime.
  const refreshUser = useCallback(() => {
    const generation = generationRef.current;
    return loadProfile(() => generation === generationRef.current);
  }, [loadProfile]);

  // On app startup (and on any page refresh), tries to get a new csrf
  // token. It only works if the access_token cookie is still valid, so it
  // also serves to find out whether the session is still active.
  const checkSession = useCallback((): Promise<void> => {
    if (inFlightCheckRef.current) return inFlightCheckRef.current;
    const generation = ++generationRef.current;
    const isCurrent = () => generation === generationRef.current;
    const run = (async () => {
      try {
        const csrfToken = await withTransientRetry(fetchCsrfToken, isCurrent);
        if (!isCurrent()) return;
        setCsrfToken(csrfToken);
        isAuthenticatedRef.current = true;
        setIsAuthenticated(true);
      } catch {
        // Login in the meantime: this failure no longer says anything about the current session.
        if (!isCurrent() || isAuthenticatedRef.current) return;
        setCsrfToken(null);
        setIsAuthenticated(false);
        setUser(null);
        setIsLoadingUser(false);
        return;
      }
      await loadProfile(isCurrent);
    })();
    inFlightCheckRef.current = run;
    void run.finally(() => {
      if (inFlightCheckRef.current === run) inFlightCheckRef.current = null;
    });
    return run;
  }, [loadProfile]);

  // Login/logout tornam qualquer verificacao a decorrer obsoleta.
  const invalidateChecks = useCallback(() => {
    generationRef.current++;
    inFlightCheckRef.current = null;
  }, []);

  useEffect(() => {
    checkSession().finally(() => setIsAuthLoading(false));
  }, [checkSession]);

  // Tab coming back from suspension (or network coming back) without a
  // known session: asks the backend again, the cookie may still be valid.
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'visible' && !isAuthenticatedRef.current) void checkSession();
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('online', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('online', recheck);
    };
  }, [checkSession]);

  // Called by Login/Register/AuthCallback as soon as the backend confirms
  // the session and returns a csrfToken.
  //
  // useCallback here (and in logout/updateUser below) is not just style:
  // without it, the Provider `value` (see useMemo further below) is never
  // really stable: even memoized, a useMemo with a new function on every
  // render in its deps is invalidated on every render anyway. This was
  // exactly what was happening: each AuthProvider render (which happens
  // several times during the login flow itself - fetchCsrfToken ->
  // setIsAuthenticated -> refreshUser -> setIsLoadingUser) recreated a new
  // `value` object, and a new Context.Provider value = ALL useAuth()
  // consumers below (PageLayout, Navbar, all pages inside PrivateRoute,
  // CommandPalette, ...) re-render, even those that have nothing to do with
  // auth. This is what gave the feeling that "the whole app rebuilds"
  // whenever someone signs into the account.
  const login = useCallback((csrfToken: string) => {
    // Module caches belong to one user: new session, clean cache (F-07).
    resetCalendarStatus();
    clearQueryCache();
    runSessionResets();
    // An old check (still retrying) can no longer undo this login.
    invalidateChecks();
    setCsrfToken(csrfToken);
    isAuthenticatedRef.current = true;
    setIsAuthenticated(true);
    setIsAuthLoading(false);
    void refreshUser();
  }, [invalidateChecks, refreshUser]);

  const logout = useCallback(async () => {
    // Before logout (needs the session): the device stops receiving this
    // account's notifications. Best effort, never blocks the logout.
    try {
      const hadPush = await unsubscribeThisDevice();
      if (hadPush && userIdRef.current) clearPushPromptAnswered(userIdRef.current);
    } catch (err) {
      console.error('Push unsubscribe on logout failed:', err);
    }
    try {
      await logoutRequest();
    } catch (err) {
      console.error('Logout request failed (clearing local state anyway):', err);
    } finally {
      invalidateChecks();
      setCsrfToken(null);
      resetCalendarStatus();
      clearQueryCache();
      clearRecents(userIdRef.current);
      clearUserStorage();
      runSessionResets();
      isAuthenticatedRef.current = false;
      setIsAuthenticated(false);
      setUser(null);
      setIsLoadingUser(false);
    }
  }, [invalidateChecks]);

  // Allows updating the user in memory immediately after a PATCH to the
  // profile, without needing a new GET request.
  const updateUser = useCallback((updated: User) => {
    setUser(updated);
  }, []);

  const value = useMemo(
    () => ({
      isAuthenticated,
      isAuthLoading,
      user,
      isLoadingUser,
      login,
      logout,
      updateUser,
      refreshUser,
    }),
    [isAuthenticated, isAuthLoading, user, isLoadingUser, login, logout, updateUser, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
