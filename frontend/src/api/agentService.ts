import api from './client';
import type { AgentConfig } from '../types/models';

// AGENT CONFIG (/agent page)
// Same endpoints the local pmaxing-agent uses to fetch the rules
// on each polling cycle, authenticated with x-api-key. Here we use the
// normal JWT session, but it is the same JwtOrApiKeyAuthGuard on the
// backend side.
export const getAgentConfig = async (): Promise<AgentConfig> => {
  const response = await api.get<AgentConfig>('/agent/config');
  return response.data;
};

// PUT instead of PATCH: the page always sends the complete object (the
// form controls all fields), so a total replace is simpler
// to reason about than a partial merge.
export const updateAgentConfig = async (
  config: Omit<AgentConfig, 'isConfigured'>,
): Promise<AgentConfig> => {
  const response = await api.put<AgentConfig>('/agent/config', config);
  return response.data;
};
