import { useState, type FormEvent } from 'react';
import Modal from '../UI/Modal';
import Select from '../UI/Select';
import Button from '../UI/Button';
import FormError from '../UI/FormError';
import { useI18n } from '../../i18n/useI18n';
import type { Area } from '../../types/models';

interface MoveEntryModalProps {
  // Destination courses (without the current one).
  targets: Area[];
  onClose: () => void;
  // Rejects if it cannot be moved.
  onMove: (areaId: string) => Promise<void>;
}

export default function MoveEntryModal({ targets, onClose, onMove }: MoveEntryModalProps) {
  const { t } = useI18n();
  const [areaId, setAreaId] = useState('');
  const [isMoving, setIsMoving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!areaId) return;
    setIsMoving(true);
    setError('');
    try {
      await onMove(areaId);
      onClose();
    } catch {
      setError(t('f7Study.notebook.moveError'));
      setIsMoving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('f7Study.notebook.move')}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-sm text-neutral-400">{t('f7Study.notebook.moveIntro')}</p>
        {targets.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('f7Study.notebook.noTargets')}</p>
        ) : (
          <Select aria-label={t('f7Study.notebook.target')} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="" disabled>
              {t('f7Study.notebook.target')}
            </option>
            {targets.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        )}
        {error && <FormError message={error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={!areaId || isMoving}>
            {isMoving ? t('common.saving') : t('f7Study.notebook.moveSubmit')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
