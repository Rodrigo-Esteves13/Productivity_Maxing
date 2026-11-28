import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { translateNow } from '../i18n/translate';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB, same limit as the backend
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export interface UseAvatarUploadResult {
  selectedFile: File | null;
  previewUrl: string | null;
  removePhoto: boolean;
  error: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileChange: (e: ChangeEvent<HTMLInputElement>) => void;
  handleRemovePhotoClick: () => void;
  reset: () => void;
}

/**
 * Encapsulates file selection, validation (type/size) and preview
 * generation for the avatar upload.
 *
 * Preview generation passes the image through a <canvas> instead of using
 * URL.createObjectURL directly on the file bytes. This forces the browser
 * to decode the file as real image pixels before we show it: a "polyglot"
 * file (valid image bytes + hidden payload after them) does not survive
 * this round-trip, and files that are not really images (despite the
 * extension/mimetype) are rejected here, before they go to the backend.
 */
export function useAvatarUpload(): UseAvatarUploadResult {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedFile) return;
    let cancelled = false;

    createImageBitmap(selectedFile)
      .then((bitmap) => {
        if (cancelled) return;
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
        bitmap.close();
        setPreviewUrl(canvas.toDataURL('image/png'));
      })
      .catch(() => {
        if (cancelled) return;
        setError(translateNow('hook.thisFileDoesNotLookLike'));
        setSelectedFile(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFile]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError(translateNow('hook.usePngJpgWebpOrGif'));
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setError(translateNow('hook.imageMustBeUnder5mb'));
      return;
    }

    setError('');
    setRemovePhoto(false);
    setSelectedFile(file);
  };

  const handleRemovePhotoClick = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setRemovePhoto(true);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const reset = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setRemovePhoto(false);
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return {
    selectedFile,
    previewUrl,
    removePhoto,
    error,
    fileInputRef,
    handleFileChange,
    handleRemovePhotoClick,
    reset,
  };
}
