import { useState, type FormEvent } from 'react';
import Button from '../UI/Button';
import Textarea from '../UI/Textarea';
import { FEEDBACK_REPLY_MAX_LENGTH, replyToAdminReply } from '../../api/feedbackService';
import { useFeedback } from '../../context/useFeedback';
import { useI18n } from '../../i18n/useI18n';
import { getApiMessage } from '../../lib/httpError';
import { formatDateTime } from '../../lib/timeFormat';
import type { MyFeedbackItem } from '../../types/models';

const ROWS = 3;

interface FeedbackUserReplyProps {
  item: Pick<MyFeedbackItem, 'id' | 'userReply' | 'userRepliedAt'>;
  // After saving.
  onChanged: () => void;
}

// The author's answer to the team reply: shows it, and writes or edits it.
export default function FeedbackUserReply({ item, onChanged }: FeedbackUserReplyProps) {
  const { t, lang } = useI18n();
  const { notify } = useFeedback();
  const [isEditing, setIsEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const isEmpty = message.trim() === '';

  const open = () => {
    setMessage(item.userReply ?? '');
    setIsEditing(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isEmpty || isSaving) return;
    setIsSaving(true);
    try {
      await replyToAdminReply(item.id, message.trim());
      notify(t('f8admin.mine.saved'), 'success');
      setIsEditing(false);
      onChanged();
    } catch (caught) {
      notify(getApiMessage(caught, t('f8admin.mine.failed')), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mt-2 ml-4">
      {item.userReply && !isEditing && (
        <div className="mb-2 rounded-lg border-l-2 border-sky-700 bg-neutral-950/60 px-3 py-2">
          <p className="text-xs text-neutral-400">
            {t('f8admin.mine.yourReply')}
            {item.userRepliedAt && ` · ${formatDateTime(item.userRepliedAt, lang)}`}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-neutral-200">{item.userReply}</p>
        </div>
      )}
      {isEditing ? (
        <form onSubmit={(e) => void submit(e)} className="space-y-2">
          <Textarea
            aria-label={t('f8admin.mine.yourReply')}
            placeholder={t('f8admin.mine.placeholder')}
            value={message}
            rows={ROWS}
            maxLength={FEEDBACK_REPLY_MAX_LENGTH}
            onChange={(e) => setMessage(e.target.value)}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => setIsEditing(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={isEmpty || isSaving}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" size="sm" variant="secondary" onClick={open}>
          {t(item.userReply ? 'f8admin.mine.editReply' : 'f8admin.mine.reply')}
        </Button>
      )}
    </div>
  );
}
