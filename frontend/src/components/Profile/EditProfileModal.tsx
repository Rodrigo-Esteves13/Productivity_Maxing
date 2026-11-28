import { useEffect, useState, type SyntheticEvent } from 'react';
import Modal from '../UI/Modal';
import FormField from '../UI/FormField';
import Input from '../UI/Input';
import FormError from '../UI/FormError';
import Button from '../UI/Button';
import ActionButton from '../UI/ActionButton';
import AvatarUploadField from './AvatarUploadField';
import PasswordSection from './PasswordSection';
import { useAvatarUpload } from '../../hooks/useAvatarUpload';
import { usePasswordForm } from '../../hooks/usePasswordForm';
import { updateUserProfile, uploadAvatar, removeAvatar } from '../../api/userService';
import type { User } from '../../types/models';
import { useI18n } from '../../i18n/useI18n';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  onSaved: (user: User) => void;
  // Called only after changing the password: updates the global User (so the
  // rest of the app knows this account now has a password) WITHOUT closing
  // the modal, unlike onSaved, the person should be able to see the
  // success message before closing manually.
  onUserUpdate?: (user: User) => void;
}

export default function EditProfileModal({ isOpen, onClose, user, onSaved, onUserUpdate }: EditProfileModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState(user.name ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const avatar = useAvatarUpload();
  const passwordForm = usePasswordForm({ user, onUserUpdate });

  // Whenever the modal opens, resets everything with the current user data.
  // Depends on user.id and not the user object: changing the password calls
  // onUserUpdate (new object) and the reset immediately erased the success
  // message (E-10).
  useEffect(() => {
    if (isOpen) {
      setName(user.name ?? '');
      setError('');
      avatar.reset();
      passwordForm.reset(user.hasPassword);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user.id]);

  useEffect(() => {
    if (avatar.error) setError(avatar.error);
  }, [avatar.error]);

  const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t('ui.nameCannotBeEmpty'));
      return;
    }

    setIsSubmitting(true);
    try {
      let latestUser: User = user;

      // 1. Name (only if changed)
      if (trimmedName !== (user.name ?? '')) {
        latestUser = await updateUserProfile({ name: trimmedName });
      }

      // 2. Photo: upload of a new file, or explicit removal
      if (avatar.selectedFile) {
        latestUser = await uploadAvatar(avatar.selectedFile);
      } else if (avatar.removePhoto && user.avatarUrl) {
        latestUser = await removeAvatar();
      }

      onSaved(latestUser);
    } catch (err) {
      console.error('Failed to update profile:', err);
      setError(t('ui.couldNotSaveYourChanges'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const initials = name ? name.substring(0, 2).toUpperCase() : user.email.substring(0, 2).toUpperCase();
  const displayedImage = avatar.previewUrl ?? (!avatar.removePhoto ? user.avatarUrl : null);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('ui.editProfile')}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <AvatarUploadField
          initials={initials}
          displayedImage={displayedImage}
          fileInputRef={avatar.fileInputRef}
          onFileChange={avatar.handleFileChange}
          onRemoveClick={avatar.handleRemovePhotoClick}
        />

        <FormField label={t('ui.name')} htmlFor="profile-name">
          <Input
            id="profile-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('ui.yourName')}
          />
        </FormField>

        {error && <FormError message={error} />}

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <ActionButton type="submit" disabled={isSubmitting}>
            {isSubmitting ? t('common.saving') : t('ui.saveChanges')}
          </ActionButton>
        </div>
      </form>

      <PasswordSection
        hasPassword={passwordForm.hasPassword}
        showPasswordFields={passwordForm.showPasswordFields}
        currentPassword={passwordForm.currentPassword}
        newPassword={passwordForm.newPassword}
        confirmNewPassword={passwordForm.confirmNewPassword}
        passwordError={passwordForm.passwordError}
        passwordSuccess={passwordForm.passwordSuccess}
        isSavingPassword={passwordForm.isSavingPassword}
        onShowFields={() => passwordForm.setShowPasswordFields(true)}
        onCancel={passwordForm.handleCancel}
        onCurrentPasswordChange={passwordForm.setCurrentPassword}
        onNewPasswordChange={passwordForm.setNewPassword}
        onConfirmPasswordChange={passwordForm.setConfirmNewPassword}
        onSubmit={passwordForm.handleSetPassword}
      />
    </Modal>
  );
}
