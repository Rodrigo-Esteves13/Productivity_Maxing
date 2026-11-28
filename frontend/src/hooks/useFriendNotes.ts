import { useCallback, useEffect, useRef, useState } from 'react';
import { getFriendNotesPage, type FriendNotesPage } from '../api/socialNotesService';
import { getHttpStatus } from '../lib/httpError';
import { appendNotesPage } from '../lib/socialLists';

export const FRIEND_NOTES_PAGE_SIZE = 30;
// Para pesquisar, filtrar ou reordenar e preciso tudo: paginas do maximo que o
// backend aceita (CURSOR_MAX_LIMIT).
export const FRIEND_NOTES_FULL_PAGE_SIZE = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

// Notas de um amigo, por paginas de cursor.
export function useFriendNotes(ownerId: string | undefined) {
  const [data, setData] = useState<FriendNotesPage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMoreError, setHasMoreError] = useState(false);
  // Cada carregamento da primeira pagina abre uma geracao nova: respostas de
  // paginas de uma geracao antiga (outro amigo, nova tentativa) sao ignoradas.
  const generation = useRef(0);
  const busy = useRef(false);
  // Um cursor recusado so recomeca a lista uma vez seguida (sem ciclos).
  const restarted = useRef(false);

  const load = useCallback(() => {
    if (!ownerId) return () => {};
    const current = ++generation.current;
    busy.current = false;
    // As notas (e o cursor) de um carregamento anterior nao se reaproveitam.
    setData(null);
    setIsLoading(true);
    setIsLoadingMore(false);
    setHasError(false);
    setHasMoreError(false);
    getFriendNotesPage(ownerId, FRIEND_NOTES_PAGE_SIZE)
      .then((page) => {
        if (current === generation.current) setData(page);
      })
      .catch(() => {
        if (current === generation.current) setHasError(true);
      })
      .finally(() => {
        if (current === generation.current) setIsLoading(false);
      });
    return () => {
      generation.current += 1;
    };
  }, [ownerId]);

  useEffect(() => load(), [load]);

  const cursor = data?.nextCursor ?? null;
  const loadMore = useCallback(
    async (limit: number = FRIEND_NOTES_PAGE_SIZE) => {
      if (!ownerId || !cursor || busy.current) return;
      const current = generation.current;
      busy.current = true;
      setIsLoadingMore(true);
      setHasMoreError(false);
      try {
        const page = await getFriendNotesPage(ownerId, limit, cursor);
        if (current !== generation.current) return;
        restarted.current = false;
        setData((previous) => (previous ? appendNotesPage(previous, page) : page));
      } catch (error) {
        if (current !== generation.current) return;
        const status = getHttpStatus(error);
        // Acesso retirado a meio: nada do que ja se leu fica no ecra.
        if (status === HTTP_NOT_FOUND) {
          setData(null);
          setHasError(true);
        } else if (status === HTTP_BAD_REQUEST && !restarted.current) {
          // A nota do cursor desapareceu: recomeca da primeira pagina.
          restarted.current = true;
          load();
          return;
        } else {
          setHasMoreError(true);
        }
      }
      if (current === generation.current) {
        busy.current = false;
        setIsLoadingMore(false);
      }
    },
    [ownerId, cursor, load],
  );

  return {
    data,
    isLoading,
    hasError,
    reload: load,
    hasMore: cursor !== null,
    isLoadingMore,
    hasMoreError,
    loadMore,
  };
}
