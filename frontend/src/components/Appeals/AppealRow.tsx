import { useState } from 'react';
import Button from '../UI/Button';
import Textarea from '../UI/Textarea';
import UserStatusBadge from '../Users/UserStatusBadge';
import type { AppealAdmin, AppealResolution, UserStatus } from '../../types/models';
import { useI18n } from '../../i18n/useI18n';

interface AppealRowProps {
  appeal: AppealAdmin;
  onResolve: (id: string, resolution: AppealResolution, resolutionNote?: string) => Promise<void>;
  // History row: shows the decision instead of the buttons.
  readOnly?: boolean;
}

// Side strip colored by severity: same color UserStatusBadge already
// uses for BANNED/SUSPENDED, only here it carries the information without needing
// another full border around the card. ACTIVE should not happen
// (an appeal only exists while the account is restricted), but the
// UserStatus type includes it, hence the neutral fallback.
const ACCENT: Record<UserStatus, string> = {
  BANNED: 'border-l-red-600',
  SUSPENDED: 'border-l-amber-500',
  ACTIVE: 'border-l-neutral-700',
};

export default function AppealRow({ appeal, onResolve, readOnly = false }: AppealRowProps) {
  const { t, lang } = useI18n();
  const [note, setNote] = useState('');
  const [showNoteFor, setShowNoteFor] = useState<AppealResolution | null>(null);
  // While the request is in progress the buttons stay disabled (no double submit).
  const [isSubmitting, setIsSubmitting] = useState(false);

  // The row leaves the list in the same render (optimistic removal in
  // useAppealsPage); the state only covers the instant until it leaves, and the case where it
  // fails and the row returns (it returns freshly mounted, with the buttons free).
  const confirm = async (resolution: AppealResolution) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onResolve(appeal.id, resolution, note.trim() || undefined);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className={`rounded-lg border-y border-r border-neutral-800 bg-neutral-900 p-4 border-l-4 ${ACCENT[appeal.statusAtSubmission]}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-white font-medium">
            {appeal.user.name ?? appeal.user.email}
          </p>
          <p className="text-xs text-neutral-500">{appeal.user.email}</p>
        </div>
        <UserStatusBadge status={appeal.statusAtSubmission} />
      </div>

      {appeal.reasonAtSubmission && (
        <p className="mt-3 text-xs text-neutral-500 break-words">
          {t('ui.originalReason', { reasonAtSubmission: appeal.reasonAtSubmission })}</p>
      )}

      <p className="mt-2 text-sm text-neutral-300 whitespace-pre-wrap break-words leading-relaxed">
        {appeal.message}
      </p>
      <p className="mt-2 text-xs text-neutral-500">
        {t('ui.submitted', { newDate: new Date(appeal.createdAt).toLocaleString(lang) })}</p>

      {readOnly ? (
        <div className="mt-4 space-y-1 border-t border-neutral-800 pt-3 text-xs text-neutral-400">
          <p className="font-medium text-neutral-200">
            {appeal.resolution === null
              ? t('quickWins.appealStillPending')
              : t(appeal.resolution === 'APPROVED' ? 'quickWins.appealResolvedApproved' : 'quickWins.appealResolvedDenied')}
          </p>
          {appeal.resolvedAt && (
            <p>
              {t('quickWins.appealResolvedOn', {
                date: new Date(appeal.resolvedAt).toLocaleString(lang),
                name: appeal.resolvedBy ? (appeal.resolvedBy.name ?? appeal.resolvedBy.email) : '-',
              })}
            </p>
          )}
          {appeal.resolutionNote && <p className="whitespace-pre-wrap break-words">{appeal.resolutionNote}</p>}
        </div>
      ) : showNoteFor ? (
        <div className="mt-4">
          <Textarea
            label={t(showNoteFor === 'APPROVED' ? 'ui.appealNoteApproving' : 'ui.appealNoteDenying')}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="mt-2 flex gap-2">
            <Button
              variant={showNoteFor === 'APPROVED' ? 'primary' : 'secondary'}
              className={showNoteFor === 'DENIED' ? 'border-red-800 text-red-400' : ''}
              disabled={isSubmitting}
              onClick={() => void confirm(showNoteFor)}
            >
              {t(showNoteFor === 'APPROVED' ? 'ui.confirmApprove' : 'ui.confirmDeny')}
            </Button>
            <Button variant="secondary" disabled={isSubmitting} onClick={() => setShowNoteFor(null)}>
              {t('ui.cancel')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <Button disabled={isSubmitting} onClick={() => setShowNoteFor('APPROVED')}>
            {t('ui.approve')}
          </Button>
          <Button
            variant="secondary"
            className="border-red-800 text-red-400"
            disabled={isSubmitting}
            onClick={() => setShowNoteFor('DENIED')}
          >
            {t('ui.deny')}
          </Button>
        </div>
      )}
    </div>
  );
}
