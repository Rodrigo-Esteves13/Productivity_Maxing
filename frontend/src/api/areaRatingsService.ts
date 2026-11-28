import api from './client';
import { notifyDomainChanged } from '../lib/domainEvents';
import type { AreaRating, AreaRatingField, RatingStats } from '../types/models';

export const getAreaRatings = async (): Promise<AreaRating[]> => {
  const response = await api.get<AreaRating[]>('/area-ratings');
  return response.data;
};

// Optional period (must be the user's); without it, all non-archived ones.
export const getRatingStats = async (periodId?: string, signal?: AbortSignal): Promise<RatingStats> => {
  const response = await api.get<RatingStats>('/area-ratings/stats', { params: { periodId }, signal });
  return response.data;
};

// Sends only the changed field (null clears it).
export const setAreaRating = async (
  areaId: string,
  field: AreaRatingField,
  value: number | null,
): Promise<AreaRating> => {
  const response = await api.put<AreaRating>(`/area-ratings/${areaId}`, { [field]: value });
  // Averages and "you have ratings" (Dashboard, Ratings page) reload.
  notifyDomainChanged('ratings');
  return response.data;
};
