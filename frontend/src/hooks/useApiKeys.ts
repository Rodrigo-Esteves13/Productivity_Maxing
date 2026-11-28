import { useCallback, useEffect, useState } from 'react';
import { getApiKeys, createApiKey, renameApiKey, revokeApiKey } from '../api/apiKeysService';
import type { ApiKeySummary, ApiKeyScope } from '../types/models';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';

interface UseApiKeysReturn {
  keys: ApiKeySummary[];
  isLoading: boolean;
  // Failed to load the list (E-11): without this "não tens keys" appeared.
  loadError: boolean;
  isCreating: boolean;
  // Failed to create (e.g. 429 at 5/min); cleared on the next attempt.
  createError: boolean;
  // Only filled right after creating a key - it is the only time the plain
  // text value exists anywhere. Clearing this (clearNewKey) after the user
  // closes the notice is intentional, the same key cannot be shown again.
  newlyCreatedKey: string | null;
  createKey: (name: string, scope?: ApiKeyScope) => Promise<boolean>;
  removeKey: (id: string) => Promise<void>;
  // Rejects on failure (the form stays open).
  renameKey: (id: string, name: string) => Promise<void>;
  reload: () => Promise<void>;
  clearNewKey: () => void;
}

export function useApiKeys(): UseApiKeysReturn {
  const { notify } = useFeedback();
  const [keys, setKeys] = useState<ApiKeySummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await getApiKeys();
      setKeys(data);
      setLoadError(false);
    } catch (error: unknown) {
      console.error('Failed to load API keys:', error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const createKey = useCallback(
    async (name: string, scope: ApiKeyScope = 'TASKS') => {
      setIsCreating(true);
      setCreateError(false);
      try {
        const { apiKey } = await createApiKey(name, scope);
        setNewlyCreatedKey(apiKey);
        await refresh();
        return true;
      } catch (error: unknown) {
        console.error('Failed to create API key:', error);
        setCreateError(true);
        return false;
      } finally {
        setIsCreating(false);
      }
    },
    [refresh],
  );

  const removeKey = useCallback(async (id: string) => {
    // Optimistic: removes from the list right away, without waiting for the
    // response - revoking is destructive and immediate, there is no reason
    // for the user to see the "dead" key in the list for one more second.
    setKeys((prev) => prev.filter((k) => k.id !== id));
    try {
      await revokeApiKey(id);
      notify(translateNow('ux4admin.keys.revoked'), 'success');
    } catch (error: unknown) {
      console.error('Failed to revoke API key:', error);
      notify(translateNow('ux4admin.keys.revokeFailed'), 'error');
      // Really failed - restores the real list from the server.
      await refresh();
    }
  }, [refresh, notify]);

  const renameKey = useCallback(
    async (id: string, name: string) => {
      try {
        await renameApiKey(id, name);
      } catch (error: unknown) {
        console.error('Failed to rename API key:', error);
        notify(translateNow('ux4global.key.renameFailed'), 'error');
        throw error;
      }
      setKeys((prev) => prev.map((k) => (k.id === id ? { ...k, name } : k)));
      notify(translateNow('ux4global.key.renamed'), 'success');
    },
    [notify],
  );

  const clearNewKey = useCallback(() => setNewlyCreatedKey(null), []);

  return {
    keys,
    isLoading,
    loadError,
    isCreating,
    createError,
    newlyCreatedKey,
    createKey,
    removeKey,
    renameKey,
    reload: refresh,
    clearNewKey,
  };
}
