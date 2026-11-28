import { useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { createFriendLink, type CodeChangeRequest } from '../../api/socialService';
import { friendLinkUrl } from '../../lib/friendLink';
import { useFeedback } from '../../context/useFeedback';
import { LinkIcon } from '../UI/Icons';
import type { CodeRequestOutcome } from '../../hooks/useSocial';

const MIN_REASON = 10;
const MAX_REASON = 500;

// Message for each result that is not success.
const OUTCOME_ERROR_KEY: Partial<Record<CodeRequestOutcome, string>> = {
  ALREADY_PENDING: 'social.code.errorPending',
  TOO_MANY: 'social.code.errorTooMany',
  INVALID: 'social.code.errorInvalid',
  ERROR: 'social.code.errorGeneric',
};

interface Props {
  code: string;
  request: CodeChangeRequest | null;
  onRequestChange: (reason: string) => Promise<CodeRequestOutcome>;
}

// The code cannot be changed by yourself (so nobody rotates it needlessly): you ask
// the admin, with a reason, and the result appears here.
export default function FriendCodeCard({ code, request, onRequestChange }: Props) {
  const { t } = useI18n();
  const { notify } = useFeedback();
  const [copied, setCopied] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const pending = request?.status === 'PENDING';
  const rejected = request?.status === 'REJECTED';
  const reasonLength = reason.trim().length;
  const canSend = reasonLength >= MIN_REASON && !isSending;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // o codigo continua visivel
    }
  };

  // Signed link (7 days): whoever opens it becomes a friend right away. On phones it opens
  // the system share sheet; elsewhere it copies to the clipboard.
  const shareLink = async () => {
    setIsSharing(true);
    try {
      const url = friendLinkUrl(await createFriendLink());
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: t('social.link.shareTitle'), url });
          return;
        } catch (error) {
          // Closed the share sheet: not an error, it just does not copy.
          if (error instanceof DOMException && error.name === 'AbortError') return;
        }
      }
      await navigator.clipboard.writeText(url);
      notify(t('social.link.copied'), 'success');
    } catch {
      notify(t('social.link.failed'), 'error');
    } finally {
      setIsSharing(false);
    }
  };

  const send = async () => {
    setIsSending(true);
    setErrorKey(null);
    const outcome = await onRequestChange(reason.trim());
    setIsSending(false);
    if (outcome === 'SENT' || outcome === 'ALREADY_PENDING') {
      // Pending (new or existing): the card shows the status.
      setIsAsking(false);
      setReason('');
    }
    setErrorKey(OUTCOME_ERROR_KEY[outcome] ?? null);
  };

  return (
    <section className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4">
      <h2 className="text-sm font-semibold text-white">{t('social.code.title')}</h2>
      <p className="mt-1 text-xs text-neutral-500">{t('social.code.hint')}</p>
      <p className="mt-1 text-xs text-neutral-500">{t('social.link.hint')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded-md bg-neutral-800 px-3 py-1.5 font-mono text-sm text-violet-300 select-all break-all">
          {code}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-500 pointer-coarse:min-h-11"
        >
          {copied ? t('packs.list.copied') : t('social.code.copy')}
        </button>
        <button
          type="button"
          disabled={isSharing}
          onClick={() => void shareLink()}
          className="inline-flex items-center gap-1.5 rounded-md border border-neutral-700 px-3 py-1.5 text-sm font-medium text-neutral-200 hover:border-violet-500/60 hover:text-white disabled:opacity-50 pointer-coarse:min-h-11"
        >
          <LinkIcon className="h-4 w-4" aria-hidden="true" />
          {t('social.link.share')}
        </button>
        {!pending && !isAsking && (
          <button type="button" onClick={() => setIsAsking(true)} className="text-sm text-neutral-400 hover:text-white pointer-coarse:min-h-11">
            {t('social.code.request')}
          </button>
        )}
      </div>

      {pending && <p className="mt-3 text-xs text-amber-400">{t('social.code.pending')}</p>}
      {errorKey && (
        <p role="alert" className="mt-2 text-xs text-red-400">
          {t(errorKey)}
        </p>
      )}
      {rejected && !isAsking && (
        <div className="mt-3 text-xs text-neutral-400">
          <p className="text-red-400">{t('social.code.rejected')}</p>
          {request?.adminNote && <p className="mt-1 break-words">{t('social.code.note', { note: request.adminNote })}</p>}
        </div>
      )}

      {isAsking && (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-neutral-500">{t('social.code.requestHint')}</p>
          <textarea
            value={reason}
            maxLength={MAX_REASON}
            rows={3}
            aria-label={t('social.code.reason')}
            placeholder={t('social.code.reason')}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-md border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white placeholder:text-neutral-600 focus:border-violet-500 focus:outline-none"
          />
          <p className={`text-xs ${reasonLength >= MIN_REASON ? 'text-neutral-500' : 'text-amber-400'}`}>
            {t('social.code.reasonCount', { count: reasonLength, min: MIN_REASON, max: MAX_REASON })}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canSend}
              onClick={() => void send()}
              className="rounded-md bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50 pointer-coarse:min-h-11"
            >
              {t('social.code.send')}
            </button>
            <button type="button" onClick={() => setIsAsking(false)} className="text-sm text-neutral-400 hover:text-white pointer-coarse:min-h-11">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
