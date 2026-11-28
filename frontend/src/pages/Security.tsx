import { useMemo, useState } from 'react';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import ErrorState from '../components/UI/ErrorState';
import TableSkeleton from '../components/UI/TableSkeleton';
import SecurityStatsCards from '../components/Security/SecurityStatsCards';
import SecurityLogsFilters from '../components/Security/SecurityLogsFilters';
import SecurityLogsTable from '../components/Security/SecurityLogsTable';
import BannedIpsCard from '../components/Security/BannedIpsCard';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useSecurityLogsPage } from '../hooks/useSecurityLogsPage';
import { useBannedIps } from '../hooks/useBannedIps';
import { useI18n } from '../i18n/useI18n';

export default function Security() {
  const { t } = useI18n();
  useDocumentTitle(t('ui.securityLogsTitle'));
  const {
    logs,
    total,
    skip,
    pageSize,
    stats,
    filters,
    setFilters,
    clearFilters,
    isLoading,
    error,
    isPurging,
    goToNextPage,
    goToPrevPage,
    handlePurge,
    refresh,
    sort,
    toggleSort,
    exportCsv,
    isExporting,
  } = useSecurityLogsPage();

  // A single shared instance: the banned IPs card writes to it and the
  // logs table reads from it (the "banned" badge updates right away, without refresh).
  const banned = useBannedIps();
  // Expired bans no longer block, so their rows get the "Ban" button again.
  const bannedIpSet = useMemo(
    () => new Set(banned.bannedIps.filter((b) => !b.isExpired).map((b) => b.ip)),
    [banned.bannedIps],
  );

  // Clicking "Ban" on a table row only fills in the field of
  // BannedIpsCard. The admin still confirms (and may add a
  // reason) before the ban takes effect. Each request is a new object (even
  // with the same IP), so the card useEffect always runs, without remounting.
  const [banRequest, setBanRequest] = useState<{ ip: string }>({ ip: '' });
  const requestBan = (ip: string) => setBanRequest({ ip });

  return (
    <PageLayout>
      <PageHeader
        title={t('ui.securityLogs')}
        description={t('ui.areaExclusiveToAdministratorsEvery')}
      />

      <SecurityStatsCards stats={stats} />

      <BannedIpsCard banned={banned} prefill={banRequest} />

      <SecurityLogsFilters
        filters={filters}
        onChange={setFilters}
        onClear={clearFilters}
        onPurge={handlePurge}
        isPurging={isPurging}
        onRefresh={refresh}
        onExport={() => void exportCsv()}
        isExporting={isExporting}
        total={total}
      />

      {isLoading ? (
        <TableSkeleton rows={8} columns={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : (
        <SecurityLogsTable
          logs={logs}
          sort={sort}
          onSort={toggleSort}
          total={total}
          skip={skip}
          pageSize={pageSize}
          onNextPage={goToNextPage}
          onPrevPage={goToPrevPage}
          onBanIp={requestBan}
          bannedIpSet={bannedIpSet}
        />
      )}
    </PageLayout>
  );
}
