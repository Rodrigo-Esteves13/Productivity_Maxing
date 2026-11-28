import { useState } from 'react';
import { updateUserProfile } from '../api/userService';
import Button from '../components/UI/Button';
import { BellIcon } from '../components/UI/Icons';
import Modal from '../components/UI/Modal';
import ToggleRow from '../components/UI/ToggleRow';
import { useFeedback } from '../context/useFeedback';
import { usePushNotifications, type PushState } from '../hooks/usePushNotifications';
import { useI18n } from '../i18n/useI18n';
import type { User } from '../types/models';
import { markPushPromptAnswered } from './pushPromptStorage';

// States where the prompt is of no use: already on, blocked in the
// browser (only the person can unblock them in settings), unsupported or no
// VAPID key on the server.
const NOTHING_TO_ASK: ReadonlySet<PushState> = new Set(['loading', 'on', 'blocked', 'unsupported', 'unconfigured']);

export interface PushPromptDialogProps {
  user: User;
  onUserUpdate: (user: User) => void;
  onDone: () => void;
}

// Loaded separately (lazy) by PushPermissionPrompt, only for those who have not
// answered yet: other visits do not download this code.
export default function PushPromptDialog({ user, onUserUpdate, onDone }: PushPromptDialogProps) {
  const { t } = useI18n();
  const { notify } = useFeedback();
  const { state, isBusy, error, enable } = usePushNotifications();
  // Deadline reminders by push are a separate preference (off
  // by default); the person decides right here, with the checkbox in view.
  const [withDeadlines, setWithDeadlines] = useState(true);
  const needsDeadlineChoice = !user.deadlinePushReminders;

  // The answer is saved right on click: even if the browser prompt
  // is closed or fails, the app does not insist again.
  const close = () => {
    markPushPromptAnswered(user.id);
    onDone();
  };

  const handleEnable = async () => {
    markPushPromptAnswered(user.id);
    const result = await enable();
    // Failed (e.g. no service worker): stays open showing the error.
    if (result === null) return;
    if (result === 'on') {
      if (needsDeadlineChoice && withDeadlines) {
        try {
          onUserUpdate(await updateUserProfile({ deadlinePushReminders: true }));
        } catch {
          notify(t('ui.couldNotSaveThePreference'), 'error');
        }
      }
      notify(t('push.enabled'), 'success');
    }
    onDone();
  };

  if (NOTHING_TO_ASK.has(state) && !error) return null;

  return (
    <Modal isOpen onClose={close} title={t('pushPrompt.title')}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10">
          <BellIcon aria-hidden width={20} height={20} className="text-violet-300" />
        </span>
        <div className="min-w-0 text-sm">
          <p className="text-neutral-200">{t('pushPrompt.body')}</p>
          <p className="mt-2 text-neutral-500">{t('pushPrompt.control')}</p>
        </div>
      </div>

      {needsDeadlineChoice && (
        <div className="mt-4">
          <ToggleRow
            variant="card"
            label={t('prefs.pushReminders')}
            description={t('pushPrompt.deadlinesHelp')}
            checked={withDeadlines}
            disabled={isBusy}
            onChange={setWithDeadlines}
          />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-400">
          {error === 'noWorker' ? t('push.noWorker') : t('push.error')}
        </p>
      )}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" className="px-4" onClick={close} disabled={isBusy}>
          {error ? t('common.close') : t('pushPrompt.later')}
        </Button>
        {!error && (
          <Button className="px-4" onClick={() => void handleEnable()} disabled={isBusy}>
            {isBusy ? t('pushPrompt.enabling') : t('push.enable')}
          </Button>
        )}
      </div>
    </Modal>
  );
}
