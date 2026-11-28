import { useState, useEffect, type FormEvent } from 'react';
import Modal from '../UI/Modal';
import FormField from '../UI/FormField';
import Input from '../UI/Input';
import Button from '../UI/Button';
import FormError from '../UI/FormError';
import { updateProgram } from '../../api/academicService';
import type { AcademicProgram } from '../../types/models';
import { useFeedback } from '../../context/useFeedback';
import { useI18n } from '../../i18n/useI18n';

interface RenameProgramModalProps {
  isOpen: boolean;
  onClose: () => void;
  program: AcademicProgram;
  onRenamed: () => void;
}

export default function RenameProgramModal({
  isOpen,
  onClose,
  program,
  onRenamed,
}: RenameProgramModalProps) {
  const { t } = useI18n();
  const { notify } = useFeedback();
  const [name, setName] = useState(program.name);
  const [roundFinalGrade, setRoundFinalGrade] = useState(program.roundFinalGrade);
  const [roundInterimGrades, setRoundInterimGrades] = useState(program.roundInterimGrades);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-syncs the fields every time a different program's modal opens.
  useEffect(() => {
    if (isOpen) {
      setName(program.name);
      setRoundFinalGrade(program.roundFinalGrade);
      setRoundInterimGrades(program.roundInterimGrades);
    }
  }, [isOpen, program.name, program.roundFinalGrade, program.roundInterimGrades]);

  const handleClose = () => {
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await updateProgram(program.id, { name: name.trim(), roundFinalGrade, roundInterimGrades });
      onRenamed();
      handleClose();
    } catch {
      setError(t('program.save.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Archiving hides the program from the selector without deleting anything; restoring reverts it.
  const handleToggleArchive = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      await updateProgram(program.id, { isActive: !program.isActive });
      notify(t(program.isActive ? 'quickWins.programArchived' : 'quickWins.programRestored'), 'success');
      onRenamed();
      handleClose();
    } catch {
      setError(t('program.save.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title={t('program.settings')}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label={t('program.name')} htmlFor="rename-program-name">
          <Input
            id="rename-program-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            required
          />
        </FormField>

        <label
          htmlFor="rename-program-round-final-grade"
          className="flex items-start gap-2.5 rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 cursor-pointer"
        >
          <input
            id="rename-program-round-final-grade"
            type="checkbox"
            checked={roundFinalGrade}
            onChange={(e) => setRoundFinalGrade(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-neutral-600 bg-neutral-800 text-violet-500 focus:ring-violet-500 focus:ring-offset-neutral-900"
          />
          <span>
            <span className="block text-sm text-neutral-200">
              {t('program.round.label')}
            </span>
            <span className="block text-xs text-neutral-500">
              {t('program.round.editHelp')}
            </span>
          </span>
        </label>

        <label
          htmlFor="rename-program-round-interim-grades"
          className="flex items-start gap-2.5 rounded-lg border border-neutral-800 bg-neutral-900/50 p-3 cursor-pointer"
        >
          <input
            id="rename-program-round-interim-grades"
            type="checkbox"
            checked={roundInterimGrades}
            onChange={(e) => setRoundInterimGrades(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-neutral-600 bg-neutral-800 text-violet-500 focus:ring-violet-500 focus:ring-offset-neutral-900"
          />
          <span>
            <span className="block text-sm text-neutral-200">
              {t('program.roundInterim.label')}
            </span>
            <span className="block text-xs text-neutral-500">
              {t('program.roundInterim.help')}
            </span>
          </span>
        </label>

        <div className="flex items-start justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-900/50 p-3">
          <div>
            <p className="text-sm text-neutral-200">
              {t(program.isActive ? 'quickWins.programArchive' : 'quickWins.programRestore')}
            </p>
            <p className="text-xs text-neutral-500">
              {t(program.isActive ? 'quickWins.programArchiveHelp' : 'quickWins.programRestoreHelp')}
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" disabled={isSubmitting} onClick={() => void handleToggleArchive()}>
            {t(program.isActive ? 'quickWins.programArchiveAction' : 'quickWins.programRestoreAction')}
          </Button>
        </div>

        {error && <FormError message={error} />}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={handleClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={isSubmitting || !name.trim()}>
            {isSubmitting ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
