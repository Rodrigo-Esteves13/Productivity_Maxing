import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import { friendNotesPath, friendPath, socialTabPath } from '../lib/appLinks';
import ErrorState from '../components/UI/ErrorState';
import EmptyState from '../components/UI/EmptyState';
import TableSkeleton from '../components/UI/TableSkeleton';
import useDocumentTitle from '../hooks/useDocumentTitle';
import Button from '../components/UI/Button';
import SearchField from '../components/UI/SearchField';
import Select from '../components/UI/Select';
import { areaColorOf } from '../components/SharedWithMe/sharedWithMeLabels';
import { useListSearch } from '../hooks/useListSearch';
import { FRIEND_NOTES_FULL_PAGE_SIZE, useFriendNotes } from '../hooks/useFriendNotes';
import { useI18n } from '../i18n/useI18n';
import {
  ALL_AREAS,
  filterNotesByArea,
  sortFriendNotes,
  type FriendNoteSort,
} from '../lib/socialLists';

const NOTE_SORTS: FriendNoteSort[] = ['newest', 'oldest', 'title'];
const NOTE_SORT_LABEL: Record<FriendNoteSort, string> = {
  newest: 'ux4social.sort.newest',
  oldest: 'ux4social.sort.oldest',
  title: 'ux4social.sort.title',
};

export default function FriendNotes() {
  const { t, lang } = useI18n();
  const { ownerId } = useParams<{ ownerId: string }>();
  const { data, isLoading, hasError, reload, hasMore, isLoadingMore, hasMoreError, loadMore } = useFriendNotes(ownerId);
  useDocumentTitle(t('social.notes.pageTitle'));

  const entries = useMemo(() => data?.entries ?? [], [data]);
  const areas = data?.areas ?? [];
  const [areaId, setAreaId] = useState(ALL_AREAS);
  const [sort, setSort] = useState<FriendNoteSort>('newest');
  const inArea = useMemo(() => filterNotesByArea(entries, areaId), [entries, areaId]);
  const search = useListSearch(inArea, (e) => [e.title, e.areaName]);
  const visible = useMemo(() => sortFriendNotes(search.filtered, sort), [search.filtered, sort]);
  const isFiltered = search.isFiltering || areaId !== ALL_AREAS;
  // Pesquisa, filtro e ordens que nao sejam a do servidor valem sobre TODAS as
  // notas: vai buscar as paginas que faltam.
  const needsAll = search.query.trim() !== '' || areaId !== ALL_AREAS || sort !== 'newest';
  const isIncomplete = needsAll && hasMore;

  useEffect(() => {
    if (isIncomplete && !isLoadingMore && !hasMoreError) void loadMore(FRIEND_NOTES_FULL_PAGE_SIZE);
  }, [isIncomplete, isLoadingMore, hasMoreError, loadMore]);

  return (
    <PageLayout>
      <Breadcrumbs
        items={[
          { label: t('nav.social'), to: socialTabPath('friends') },
          { label: data?.ownerName ?? t('social.anonymous'), to: ownerId ? friendPath(ownerId) : undefined },
          { label: t('social.notes.crumb') },
        ]}
      />
      <PageHeader
        title={t('social.notes.pageTitleOf', { name: data?.ownerName ?? t('social.anonymous') })}
        description={t('social.notes.readOnlyHint')}
      />
      {isLoading ? (
        <TableSkeleton rows={5} columns={3} />
      ) : hasError || !data ? (
        <ErrorState message={t('social.notes.noAccess')} onRetry={reload} />
      ) : data.entries.length === 0 ? (
        <EmptyState message={t('social.notes.noEntries')} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <SearchField value={search.query} onChange={search.setQuery} label={t('ux4social.notes.search')} />
            {areas.length > 1 && (
              <Select
                aria-label={t('ux4social.notes.areaFilter')}
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
                className="py-2 pointer-coarse:min-h-11"
              >
                <option value={ALL_AREAS}>{t('ux4social.notes.allAreas')}</option>
                {areas.map((a) => (
                  <option key={a.areaId} value={a.areaId}>
                    {a.areaName}
                  </option>
                ))}
              </Select>
            )}
            <Select
              aria-label={t('ux4social.notes.sortLabel')}
              value={sort}
              onChange={(e) => setSort(e.target.value as FriendNoteSort)}
              className="py-2 pointer-coarse:min-h-11"
            >
              {NOTE_SORTS.map((value) => (
                <option key={value} value={value}>
                  {t(NOTE_SORT_LABEL[value])}
                </option>
              ))}
            </Select>
            {isFiltered && (
              <span className="text-xs text-neutral-500">
                {t('search.count', { shown: visible.length, total: data.total })}
              </span>
            )}
          </div>
          {isIncomplete && !hasMoreError && (
            <p role="status" className="mb-3 text-xs text-neutral-500">
              {t('f7social.notes.loadingAll', { loaded: entries.length, total: data.total })}
            </p>
          )}
          {visible.length === 0 && isIncomplete ? null : visible.length === 0 ? (
            <EmptyState
              message={
                search.isFiltering
                  ? t('search.noResultsFor', { query: search.query.trim() })
                  : t('search.noResults')
              }
            />
          ) : (
        <ul className="space-y-2">
          {visible.map((e) => (
            <li key={e.id}>
              <Link
                to={`${friendNotesPath(ownerId ?? '')}/${encodeURIComponent(e.id)}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-900/40 p-3 hover:border-neutral-700"
              >
                <span className="min-w-0 truncate text-sm font-medium text-white" title={e.title}>
                  {e.entryType === 'CLASS' && e.classNumber !== null ? `#${e.classNumber} · ` : ''}
                  {e.title}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-neutral-500">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: areaColorOf(e.areaColor) }}
                  />
                  {e.areaName} · {new Date(e.date).toLocaleDateString(lang)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
          )}
          {hasMoreError ? (
            <ErrorState
              message={t('f7social.notes.loadMoreError')}
              onRetry={() => void loadMore(needsAll ? FRIEND_NOTES_FULL_PAGE_SIZE : undefined)}
            />
          ) : (
            hasMore &&
            !needsAll && (
              <div className="mt-4 flex justify-center">
                <Button variant="secondary" onClick={() => void loadMore()} disabled={isLoadingMore}>
                  {isLoadingMore ? t('f7social.notes.loading') : t('f7social.notes.loadMore')}
                </Button>
              </div>
            )
          )}
        </>
      )}
    </PageLayout>
  );
}
