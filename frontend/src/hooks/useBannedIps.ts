import { useCallback, useEffect, useState } from 'react';
import { getBannedIps, banIp, unbanIp, type BanDuration } from '../api/bannedIpsService';
import type { BannedIp } from '../types/models';
import { translateNow } from '../i18n/translate';

export type BannedIpsState = ReturnType<typeof useBannedIps>;

export function useBannedIps() {
  const [bannedIps, setBannedIps] = useState<BannedIp[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchAll = useCallback(async () => {
    try {
      setIsLoading(true);
      setError('');
      const data = await getBannedIps();
      setBannedIps(data);
    } catch {
      setError(translateNow('hook.couldNotLoadBannedIps'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const ban = useCallback(async (ip: string, duration: BanDuration, reason?: string) => {
    setIsSubmitting(true);
    setError('');
    try {
      const created = await banIp(ip, duration, reason);
      // Banning an expired IP again reuses its row: replace it, do not duplicate.
      setBannedIps((prev) => [created, ...prev.filter((b) => b.id !== created.id)]);
      return true;
    } catch (err) {
      // 409 = already banned - the backend message already says so, showing it
      // directly is more useful than a "generic error" here.
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        translateNow('hook.couldNotBanThisIp');
      setError(message);
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  const unban = useCallback(async (id: string) => {
    setError('');
    try {
      await unbanIp(id);
      setBannedIps((prev) => prev.filter((b) => b.id !== id));
      return true;
    } catch {
      setError(translateNow('hook.couldNotUnbanThisIp'));
      return false;
    }
  }, []);

  return { bannedIps, isLoading, error, isSubmitting, ban, unban, refetch: fetchAll };
}
