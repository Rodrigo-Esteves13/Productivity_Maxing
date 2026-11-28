import type { UserStatus } from '../../types/models';
import { useI18n } from '../../i18n/useI18n';
import { useEnumLabel } from '../../hooks/useEnumLabel';

interface UserStatusBadgeProps {
  status: UserStatus | undefined;
  suspendedUntil?: string | null;
}

const STYLES: Record<UserStatus, string> = {
  ACTIVE: 'bg-violet-900/40 text-violet-400 border-violet-800',
  SUSPENDED: 'bg-amber-900/50 text-amber-400 border-amber-800',
  BANNED: 'bg-red-900/50 text-red-400 border-red-800',
};

export default function UserStatusBadge({ status, suspendedUntil }: UserStatusBadgeProps) {
  const { t, lang } = useI18n();
  const enumLabel = useEnumLabel();
  // status comes undefined in responses that do not go through
  // USER_ADMIN_SELECT (e.g. /auth/me). It should never happen in this
  // table, but by default we assume nothing instead of crashing.
  const resolved = status ?? 'ACTIVE';

  return (
    <span className={`inline-flex flex-col items-center px-2 py-1 text-xs font-semibold rounded-full border ${STYLES[resolved]}`}>
      {enumLabel(resolved)}
      {resolved === 'SUSPENDED' && suspendedUntil && (
        <span className="text-[10px] font-normal normal-case text-amber-500">
          {t('ui.until2', { newDate: new Date(suspendedUntil).toLocaleDateString(lang) })}</span>
      )}
    </span>
  );
}
