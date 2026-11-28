import { Link, useParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import Breadcrumbs from '../components/UI/Breadcrumbs';
import ActionButton from '../components/UI/ActionButton';
import ErrorState from '../components/UI/ErrorState';
import TableSkeleton from '../components/UI/TableSkeleton';
import Select from '../components/UI/Select';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useTaskPackImport } from '../hooks/useTaskPackImport';
import { useI18n } from '../i18n/useI18n';
import SelectionToolbar from '../components/UI/SelectionToolbar';
import TaskReadinessBadges from '../components/UI/TaskReadinessBadges';
import { formatHandIn, formatTaskDue } from '../lib/taskReadiness';
import ConfirmActionDialog from '../components/ClassGroup/ConfirmActionDialog';
import { useConfirmAction } from '../hooks/useConfirmAction';

export default function ImportTaskPack() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('packs.import.docTitle'));
  const { code } = useParams<{ code: string }>();
  const {
    state, preview, areas, selected, areaChoice, isImporting, result, importError, missingArea,
    replaceExisting, setReplaceExisting, toggle, selectAll, selectNone, chooseArea, runImport,
  } = useTaskPackImport(code);
  const confirm = useConfirmAction(t('packs.import.error'));

  // Replacing deletes tasks: always asks for confirmation first.
  const handleImport = () => {
    if (!replaceExisting) {
      void runImport();
      return;
    }
    confirm.request({
      title: t('packs.import.replaceConfirmTitle'),
      message: t('packs.import.replaceConfirmBody'),
      confirmLabel: t('packs.import.replaceConfirmButton'),
      tone: 'danger',
      run: runImport,
    });
  };

  const crumbs = (
    <Breadcrumbs
      items={[
        { label: t('nav.tasks'), to: '/tasks' },
        { label: t('nav.taskPacks'), to: '/task-packs' },
        { label: preview?.name ?? t('packs.import.docTitle') },
      ]}
    />
  );

  if (state === 'loading') {
    return <PageLayout><TableSkeleton rows={4} columns={3} /></PageLayout>;
  }
  if (state === 'not-found' || state === 'error' || !preview) {
    return (
      <PageLayout>
        {crumbs}
        <ErrorState message={state === 'not-found' ? t('packs.import.notFound') : t('packs.import.error')} />
      </PageLayout>
    );
  }

  if (result) {
    const errorById = new Map(result.results.filter((r) => !r.ok).map((r) => [r.itemId, r.error ?? '']));
    return (
      <PageLayout>
        {crumbs}
        <PageHeader title={t('packs.import.doneTitle')} description={t('packs.import.doneSummary', { created: result.created, failed: result.failed })} />
        {(result.replaced > 0 || result.kept > 0) && (
          <p className="mb-4 text-sm text-neutral-400">
            {t('packs.import.replacedSummary', { replaced: result.replaced, kept: result.kept })}
          </p>
        )}
        {errorById.size > 0 && (
          <ul className="mb-6 space-y-2 text-sm text-red-300">
            {preview.items.filter((i) => errorById.has(i.id)).map((i) => (
              <li key={i.id}>{i.title}: {errorById.get(i.id)}</li>
            ))}
          </ul>
        )}
        <Link to="/tasks" className="rounded-md bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500">
          {t('packs.import.goTasks')}
        </Link>
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      {crumbs}
      <PageHeader
        title={preview.name}
        description={t('packs.import.from', { name: preview.ownerName })}
        action={
          <ActionButton onClick={handleImport} disabled={isImporting || selected.size === 0 || missingArea}>
            {isImporting ? t('packs.import.importing') : t('packs.import.submit', { count: selected.size })}
          </ActionButton>
        }
      />
      <p className="mb-4 text-sm text-neutral-400">{t('packs.import.intro')}</p>
      {importError && <ErrorState message={t('packs.import.error')} />}
      {missingArea && <p className="mb-3 text-sm text-amber-300">{t('packs.import.pickSubject')}</p>}
      <label
        className={`mb-4 flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
          replaceExisting ? 'border-red-800 bg-red-950/30' : 'border-neutral-800 bg-neutral-900/30'
        }`}
      >
        <input
          type="checkbox"
          className="mt-1 accent-violet-500"
          checked={replaceExisting}
          onChange={(e) => setReplaceExisting(e.target.checked)}
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-white">{t('packs.import.replaceLabel')}</span>
          <span className="block text-xs text-neutral-400">{t('packs.import.replaceHint')}</span>
        </span>
      </label>
      <SelectionToolbar
        className="mb-3"
        selectedCount={selected.size}
        selectableCount={preview.items.length}
        onSelectAll={selectAll}
        onSelectNone={selectNone}
      />
      <ul className="space-y-2">
        {preview.items.map((item) => (
          <li key={item.id} className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-3">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 accent-violet-500"
                checked={selected.has(item.id)}
                onChange={() => toggle(item.id)}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-white">{item.title}</span>
                <span className="block text-xs text-neutral-500">
                  {formatTaskDue(item, lang)}
                  {formatHandIn(item, lang) && ` · ${formatHandIn(item, lang)}`}
                  {item.weightPercentage != null && ` · ${item.weightPercentage}%`}
                  {` · ${item.areaName}`}
                  {item.alreadyHave && ` · ${t('packs.import.alreadyHave')}`}
                </span>
                <TaskReadinessBadges
                  task={{ ...item, progressStatus: 'ON_TRACK' }}
                  className="mt-1"
                />
              </span>
            </label>
            {item.fixedAreaId === null && selected.has(item.id) && (
              <Select
                aria-label={t('packs.import.subjectFor', { title: item.title })}
                className="mt-2 max-w-xs"
                value={areaChoice[item.id] ?? ''}
                onChange={(e) => chooseArea(item.id, e.target.value)}
              >
                <option value="">{t('packs.import.chooseSubject')}</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </Select>
            )}
          </li>
        ))}
      </ul>
      <ConfirmActionDialog state={confirm} />
    </PageLayout>
  );
}
