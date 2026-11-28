import { useCallback, useEffect, useMemo, useState } from 'react';
import { getAgentConfig, updateAgentConfig } from '../api/agentService';
import type { AgentConfig } from '../types/models';
import { translateNow } from '../i18n/translate';
import { getApiMessage } from '../lib/httpError';

interface UseAgentConfigReturn {
  config: AgentConfig | null;
  isLoading: boolean;
  // Failed to load (E-11): without this the page stayed on the skeleton forever.
  loadError: boolean;
  isSaving: boolean;
  saveError: string | null;
  // Draft differs from the last loaded/saved state.
  isDirty: boolean;
  // Restores the draft to the last saved state.
  reset: () => void;
  // Requests the configuration again ("Try again" button of the load error).
  reload: () => void;
  // The component keeps editing a local draft and only calls save() when it
  // wants to persist - avoids a PUT on every key pressed in a text input
  // (e.g. while adding a domain to the list).
  updateDraft: (patch: Partial<AgentConfig>) => void;
  // Returns true on success, false on failure - the component uses this to
  // decide whether to show "Saved!" (it must never show that on a save that
  // failed, even if saveError also appears).
  save: () => Promise<boolean>;
}

// class-validator (NestJS) returns validation errors in
// { statusCode, message: string[], error }. We show that message directly
// instead of a generic "something went wrong" whenever it exists - it
// says exactly which field failed and why (e.g.
// "pollIntervalSeconds must not be greater than 3600").
function extractErrorMessage(error: unknown): string {
  return getApiMessage(error, translateNow('hook.couldNotSaveTheConfigurationTry'));
}

// Safety net: even if the form input lets something invalid through, we
// never send a pollIntervalSeconds outside the range the backend accepts
// (15-3600s, see upsert-agent-config.dto.ts) - we round and clamp here,
// instead of relying only on backend validation to reject it.
const MIN_POLL_INTERVAL_SECONDS = 15;
const MAX_POLL_INTERVAL_SECONDS = 3600;
function clampPollInterval(value: number): number {
  if (!Number.isFinite(value)) return MIN_POLL_INTERVAL_SECONDS;
  const rounded = Math.round(value);
  return Math.min(MAX_POLL_INTERVAL_SECONDS, Math.max(MIN_POLL_INTERVAL_SECONDS, rounded));
}

export function useAgentConfig(): UseAgentConfigReturn {
  const [config, setConfig] = useState<AgentConfig | null>(null);
  // Last state coming from the server (loaded or saved): basis of "unsaved".
  const [saved, setSaved] = useState<AgentConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const data = await getAgentConfig();
      setConfig(data);
      setSaved(data);
    } catch (error: unknown) {
      console.error('Failed to load agent config:', error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const isDirty = useMemo(
    () => config !== null && saved !== null && JSON.stringify(config) !== JSON.stringify(saved),
    [config, saved],
  );

  // Leaving the tab/reloading with unsaved changes asks for confirmation.
  useEffect(() => {
    if (!isDirty) return undefined;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const reset = useCallback(() => {
    setConfig(saved);
    setSaveError(null);
  }, [saved]);

  const updateDraft = useCallback((patch: Partial<AgentConfig>) => {
    setConfig((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const save = useCallback(async (): Promise<boolean> => {
    if (!config) return false;
    setIsSaving(true);
    setSaveError(null);
    try {
      const { isConfigured: _ignored, ...payload } = config;
      void _ignored;
      payload.pollIntervalSeconds = clampPollInterval(payload.pollIntervalSeconds);
      const savedConfig = await updateAgentConfig(payload);
      setConfig(savedConfig);
      setSaved(savedConfig);
      return true;
    } catch (error: unknown) {
      console.error('Failed to save agent config:', error);
      setSaveError(extractErrorMessage(error));
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [config]);

  return {
    config,
    isLoading,
    loadError,
    isSaving,
    saveError,
    isDirty,
    reset,
    reload: () => void load(),
    updateDraft,
    save,
  };
}
