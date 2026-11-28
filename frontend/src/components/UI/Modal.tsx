import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { XIcon } from './Icons';
import IconButton from './IconButton';
import { MODAL_EXIT_MS, usePresence } from '../../hooks/usePresence';
import { useI18n } from '../../i18n/useI18n';
import ConfirmDialog from './ConfirmDialog';
import { useEscapeLayer } from './modalStack';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  action?: ReactNode;
  // Maximum panel width; 'lg' is the normal form, 'wide' for previews.
  size?: ModalSize;
  // Form with unsaved text: backdrop/Escape/X ask for confirmation before closing.
  isDirty?: boolean;
}

type ModalSize = 'lg' | 'wide';

const SIZE_CLASS: Record<ModalSize, string> = {
  lg: 'max-w-lg',
  wide: 'max-w-4xl',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
}

export default function Modal({ isOpen, onClose, title, children, action, size = 'lg', isDirty = false }: ModalProps) {
  const { t } = useI18n();
  const { mounted, state } = usePresence(isOpen, MODAL_EXIT_MS);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [isAskingDiscard, setIsAskingDiscard] = useState(false);
  if (!isOpen && isAskingDiscard) setIsAskingDiscard(false);

  // Keeps the element that opened the Modal (still focused during render,
  // before any autoFocus of the children) to return focus to it on close.
  const [wasOpen, setWasOpen] = useState(false);
  const [trigger, setTrigger] = useState<Element | null>(null);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setTrigger(document.activeElement);
  }

  const requestClose = () => {
    if (isDirty) setIsAskingDiscard(true);
    else onClose();
  };

  // Escape: only the top layer reacts (a ConfirmDialog on top takes it).
  useEscapeLayer(isOpen, requestClose);

  // Focus moves inside on open (without stealing it from a child autoFocus)
  // and back to the trigger on close.
  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      (bodyRef.current ? focusableIn(bodyRef.current)[0] : undefined)?.focus();
      if (!dialog.contains(document.activeElement)) dialog.focus();
    }
    return () => {
      const active = document.activeElement;
      const lost = !active || active === document.body || dialog?.contains(active);
      if (lost && trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [isOpen, trigger]);

  // Tab is trapped inside the dialog.
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const dialog = dialogRef.current;
    if (!dialog || !(e.target instanceof Node) || !dialog.contains(e.target)) return;
    const items = focusableIn(dialog);
    if (items.length === 0) {
      e.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  if (!mounted) return null;

  return (
    <>
    {/* Clicking the dark backdrop closes the Modal */}
    <div
      data-state={state}
      className="motion-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={requestClose}
    >
      {/* Prevents a click on the form from closing the Modal by accident */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-state={state}
        className={`motion-modal bg-neutral-900 border border-neutral-800 rounded-xl shadow-2xl w-full ${SIZE_CLASS[size]} overflow-hidden flex flex-col max-h-[90dvh] outline-none`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        
        {/* Modal header */}
        <div className="flex items-center justify-between p-4 border-b border-neutral-800">
          <h2 id={titleId} className="text-lg font-bold text-white">{title}</h2>
          <div className="flex items-center gap-2">
            {action}
            <IconButton label={t('common.close')} onClick={requestClose} className="text-neutral-400">
              <XIcon />
            </IconButton>
          </div>
        </div>

        {/* Modal body (scrollable) */}
        <div ref={bodyRef} className="p-4 overflow-y-auto">
          {children}
        </div>
      </div>
    </div>
    {isAskingDiscard && (
      <ConfirmDialog
        title={t('confirmGuard.discardChanges.title')}
        message={t('confirmGuard.discardChanges.message')}
        confirmLabel={t('confirmGuard.discardChanges.confirm')}
        cancelLabel={t('confirmGuard.discardChanges.keep')}
        tone="danger"
        onConfirm={() => {
          setIsAskingDiscard(false);
          onClose();
        }}
        onCancel={() => setIsAskingDiscard(false)}
      />
    )}
    </>
  );
}
