import { useState, type SyntheticEvent  } from 'react';
import { setPasswordRequest } from '../api/authService';
import type { User } from '../types/models';
import { translateNow } from '../i18n/translate';
import { getHttpStatus, HTTP_UNAUTHORIZED } from '../lib/httpError';

export interface UsePasswordFormOptions {
  user: User;
  onUserUpdate?: (user: User) => void;
}

export interface UsePasswordFormResult {
  showPasswordFields: boolean;
  currentPassword: string;
  newPassword: string;
  confirmNewPassword: string;
  passwordError: string;
  passwordSuccess: boolean;
  isSavingPassword: boolean;
  hasPassword: boolean;
  setShowPasswordFields: (value: boolean) => void;
  setCurrentPassword: (value: string) => void;
  setNewPassword: (value: string) => void;
  setConfirmNewPassword: (value: string) => void;
  handleCancel: () => void;
  handleSetPassword: (e: SyntheticEvent<HTMLFormElement>) => Promise<void>;
  reset: (hasPassword: boolean) => void;
}

/**
 * "Add/Change password" section: action independent of the rest of the form
 * (it cannot be a <form> nested inside the main form), so it has its own
 * state and submission.
 *
 * `hasPassword` is kept in local state because the `user` prop is not
 * updated automatically after setPasswordRequest succeeds (that endpoint
 * only returns a message, not the User).
 */
export function usePasswordForm({ user, onUserUpdate }: UsePasswordFormOptions): UsePasswordFormResult {
  const [showPasswordFields, setShowPasswordFields] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [hasPassword, setHasPassword] = useState(user.hasPassword);

  const handleCancel = () => {
    setShowPasswordFields(false);
    setPasswordError('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
  };

  const handleSetPassword = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordError('');

    if (newPassword.length < 8) {
      setPasswordError(translateNow('hook.passwordMustBeAtLeast8'));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError(translateNow('hook.passwordsDoNotMatch'));
      return;
    }
    if (hasPassword && !currentPassword) {
      setPasswordError(translateNow('ui.enterCurrentPassword'));
      return;
    }

    setIsSavingPassword(true);
    try {
      await setPasswordRequest(newPassword, hasPassword ? currentPassword : undefined);
      setPasswordSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowPasswordFields(false);
      setHasPassword(true);
      // Updates the global User without closing the modal (onUserUpdate), unlike
      // onSaved, which Profile.tsx uses to close the modal after saving
      // Name/Photo.
      onUserUpdate?.({ ...user, hasPassword: true });
    } catch (error) {
      // SECURITY FIX: do not pass the error object to console.error.
      // An AxiosError includes `error.config.data`, which is the body of the failed
      // request - that is, the very plain text password the user has just typed.
      // It would be visible in the browser console and, worse, would be captured
      // automatically by any frontend error monitoring tool (Sentry and similar
      // usually serialize objects passed to console.error).
      // Only the HTTP status is read (never the whole object, see above).
      setPasswordError(
        translateNow(
          getHttpStatus(error) === HTTP_UNAUTHORIZED
            ? 'ui.currentPasswordIncorrect'
            : 'hook.couldNotUpdateYourPasswordPlease',
        ),
      );
    } finally {
      setIsSavingPassword(false);
    }
  };

  const reset = (nextHasPassword: boolean) => {
    setShowPasswordFields(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setPasswordError('');
    setPasswordSuccess(false);
    setHasPassword(nextHasPassword);
  };

  return {
    showPasswordFields,
    currentPassword,
    newPassword,
    confirmNewPassword,
    passwordError,
    passwordSuccess,
    isSavingPassword,
    hasPassword,
    setShowPasswordFields,
    setCurrentPassword,
    setNewPassword,
    setConfirmNewPassword,
    handleCancel,
    handleSetPassword,
    reset,
  };
}
