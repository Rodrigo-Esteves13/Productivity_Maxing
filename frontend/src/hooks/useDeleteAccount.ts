import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deleteAccount } from '../api/userService';
import { useAuth } from '../context/useAuth';
import { translateNow } from '../i18n/translate';
import { removeAccountStorage } from '../lib/storageKeys';

const CONFIRM_TEXT = 'DELETE';

export function useDeleteAccount() {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = () => setIsOpen(true);

  const close = () => {
    setIsOpen(false);
    setConfirmText('');
    setError(null);
  };

  const confirm = async () => {
    if (confirmText !== CONFIRM_TEXT) return;
    setIsDeleting(true);
    setError(null);
    const userId = user?.id;
    try {
      await deleteAccount();
      // The backend has already cleared the session cookie; logout() handles the
      // local state (csrf token in memory, user, isAuthenticated) and calling
      // /auth/logout again with a cookie that no longer exists does no harm.
      await logout();
      // Account deleted: the keys with its id also go away.
      if (userId) removeAccountStorage(userId);
      navigate('/login', { replace: true });
    } catch {
      setError(translateNow('hook.couldNotDeleteYourAccountPlease'));
      setIsDeleting(false);
    }
  };

  return {
    isOpen,
    confirmText,
    isDeleting,
    error,
    isConfirmEnabled: confirmText === CONFIRM_TEXT,
    setConfirmText,
    open,
    close,
    confirm,
  };
}
