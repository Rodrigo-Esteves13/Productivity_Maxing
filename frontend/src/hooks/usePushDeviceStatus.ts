import { useCallback, useEffect, useState } from 'react';
import { getPushStatus, type PushStatus } from '../api/pushService';

/**
 * How many devices of this account receive push (GET /push/status). Serves
 * to warn when something depends on push (medication reminders) and no
 * notice can arrive. `null` while loading or if the request failed: when in
 * doubt no warning is shown.
 */
export function usePushDeviceStatus(enabled: boolean) {
  const [status, setStatus] = useState<PushStatus | null>(null);

  const reload = useCallback(async () => {
    try {
      setStatus(await getPushStatus());
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  return { status, reload };
}
