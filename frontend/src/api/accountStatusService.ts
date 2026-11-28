// src/api/accountStatusService.ts
import api from './client';
import type { AccountStatusInfo, AppealAdmin, AppealResolution, PaginatedAppeals } from '../types/models';

// ACCOUNT STATUS / APPEALS (AccountBlockedPage)
// bearerToken is only filled in the "blocked right at login" case: there
// no session cookie exists at all (the login itself failed), the appealToken
// returned in that error (see AuthService.accountBlockedResponse) is sent
// via header instead. In the "blocked in the middle of a session" case, it is
// undefined and the normal cookie (withCredentials, already default in `api`)
// works on its own, see JwtBlockedAwareStrategy in the backend.
const bearerConfig = (bearerToken?: string) =>
  bearerToken ? { headers: { Authorization: `Bearer ${bearerToken}` } } : undefined;

export const getMyAccountStatus = async (bearerToken?: string): Promise<AccountStatusInfo> => {
  const response = await api.get<AccountStatusInfo>(
    '/account-status/me',
    bearerConfig(bearerToken),
  );
  return response.data;
};

export const submitAppeal = async (
  message: string,
  bearerToken?: string,
): Promise<{ id: string; createdAt: string }> => {
  const response = await api.post<{ id: string; createdAt: string }>(
    '/appeals',
    { message },
    bearerConfig(bearerToken),
  );
  return response.data;
};

// Admin only (Appeals page), status defaults to 'pending' in the backend.
export interface GetAppealsQuery {
  status?: 'pending' | 'all';
  skip?: number;
  take?: number;
}

export const getAppeals = async (query: GetAppealsQuery = {}): Promise<PaginatedAppeals> => {
  const response = await api.get<PaginatedAppeals>('/appeals', { params: query });
  return response.data;
};

export const resolveAppeal = async (
  id: string,
  resolution: AppealResolution,
  resolutionNote?: string,
): Promise<AppealAdmin> => {
  const response = await api.patch<AppealAdmin>(`/appeals/${id}/resolve`, {
    resolution,
    resolutionNote,
  });
  return response.data;
};
