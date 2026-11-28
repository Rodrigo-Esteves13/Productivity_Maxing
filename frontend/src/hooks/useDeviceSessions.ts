import { useCallback, useEffect, useState } from 'react';
import { getDeviceSessions, revokeDeviceSession, revokeOtherDeviceSessions } from '../api/authService';
import type { DeviceSession } from '../types/models';

interface UseDeviceSessionsReturn {
  sessions: DeviceSession[];
  isLoading: boolean;
  loadError: boolean;
  // Id of the session being ended now (disables the button of that row).
  revokingId: string | null;
  isRevokingOthers: boolean;
  reload: () => Promise<void>;
  revoke: (id: string) => Promise<boolean>;
  revokeOthers: () => Promise<boolean>;
}

// Data of the Devices page: sessions per device (GET /auth/sessions) and
// the two end-session actions. The page only renders.
export function useDeviceSessions(): UseDeviceSessionsReturn {
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  const reload = useCallback(async () => {
    setIsLoading(true);
    try {
      setSessions(await getDeviceSessions());
      setLoadError(false);
    } catch (error: unknown) {
      console.error('Failed to load device sessions:', error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const revoke = useCallback(async (id: string) => {
    setRevokingId(id);
    try {
      await revokeDeviceSession(id);
      setSessions((prev) => prev.filter((session) => session.id !== id));
      return true;
    } catch (error: unknown) {
      console.error('Failed to revoke device session:', error);
      return false;
    } finally {
      setRevokingId(null);
    }
  }, []);

  const revokeOthers = useCallback(async () => {
    setIsRevokingOthers(true);
    try {
      await revokeOtherDeviceSessions();
      setSessions((prev) => prev.filter((session) => session.current));
      return true;
    } catch (error: unknown) {
      console.error('Failed to sign out other devices:', error);
      return false;
    } finally {
      setIsRevokingOthers(false);
    }
  }, []);

  return { sessions, isLoading, loadError, revokingId, isRevokingOthers, reload, revoke, revokeOthers };
}
