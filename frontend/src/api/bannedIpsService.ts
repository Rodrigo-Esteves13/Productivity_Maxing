// src/api/bannedIpsService.ts
import api from './client';
import type { BannedIp } from '../types/models';

export const getBannedIps = async (): Promise<BannedIp[]> => {
  const response = await api.get<BannedIp[]>('/admin/banned-ips');
  return response.data;
};

// Same names as BAN_DURATION_MS in the backend (banned-ips.constants.ts), which
// computes the expiry date. The value is the i18n key of the label.
export const BAN_DURATION_LABEL_KEY = {
  ONE_HOUR: 'f8admin.ban.oneHour',
  ONE_DAY: 'f8admin.ban.oneDay',
  ONE_WEEK: 'f8admin.ban.oneWeek',
  ONE_MONTH: 'f8admin.ban.oneMonth',
  THREE_MONTHS: 'f8admin.ban.threeMonths',
  PERMANENT: 'f8admin.ban.permanent',
} as const;
export type BanDuration = keyof typeof BAN_DURATION_LABEL_KEY;
export const BAN_DURATIONS = Object.keys(BAN_DURATION_LABEL_KEY) as BanDuration[];
export const DEFAULT_BAN_DURATION: BanDuration = 'PERMANENT';

export const banIp = async (ip: string, duration: BanDuration, reason?: string): Promise<BannedIp> => {
  const response = await api.post<BannedIp>('/admin/banned-ips', { ip, reason, duration });
  return response.data;
};

export const unbanIp = async (id: string): Promise<{ unbanned: string }> => {
  const response = await api.delete<{ unbanned: string }>(`/admin/banned-ips/${id}`);
  return response.data;
};
