// src/api/commitmentsService.ts
import api from './client';
import type { Commitment, CommitmentsOverview, CommuteMode, ContractType } from '../types/models';

export const getCommitments = async (): Promise<CommitmentsOverview> => {
  const response = await api.get<CommitmentsOverview>('/commitments');
  return response.data;
};

export interface CommitmentInput {
  name: string;
  commuteMinutes: number;
  daysOff?: number[];
  contractType?: ContractType | null;
  /** YYYY-MM-DD of the last working day. */
  endsOn?: string | null;
  address?: string;
  commuteMode?: CommuteMode;
  // false = no weekly shifts on national holidays.
  worksOnHolidays?: boolean;
}

export const createCommitment = async (input: CommitmentInput): Promise<Commitment> => {
  const response = await api.post<Commitment>('/commitments', input);
  return response.data;
};

export const updateCommitment = async (
  id: string,
  changes: Partial<CommitmentInput>,
): Promise<Commitment> => {
  const response = await api.patch<Commitment>(`/commitments/${id}`, changes);
  return response.data;
};

export const deleteCommitment = async (id: string): Promise<void> => {
  await api.delete(`/commitments/${id}`);
};

// Home -> address preview (saves nothing; the origin is the profile home
// address, on the server).
export const estimateCommitmentCommute = async (
  address: string,
  mode: CommuteMode,
): Promise<{ commuteMinutes: number }> => {
  const response = await api.post<{ commuteMinutes: number }>('/commitments/commute/estimate', {
    address,
    mode,
  });
  return response.data;
};
