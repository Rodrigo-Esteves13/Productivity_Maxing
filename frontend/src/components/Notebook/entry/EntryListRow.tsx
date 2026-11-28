import type { ReactNode } from 'react';
import { XIcon } from '../../UI/Icons';
import IconButton from '../../UI/IconButton';

interface EntryListRowProps {
  icon: ReactNode;
  // Shown after the content, not clickable (e.g. file size).
  trailing?: ReactNode;
  // Present only in edit mode: shows the remove button with this name.
  removeLabel?: string;
  onRemove?: () => void;
  children: ReactNode;
}

// List row of an entry (useful link, attachment): icon, content and,
// in edit mode, remove button. Links and attachments had the same row copied.
export default function EntryListRow({ icon, trailing, removeLabel, onRemove, children }: EntryListRowProps) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-neutral-800 bg-neutral-900 px-2.5 py-1.5">
      <span className="shrink-0 text-neutral-500">{icon}</span>
      {children}
      {trailing}
      {onRemove && removeLabel && (
        <IconButton label={removeLabel} className={`${trailing ? '' : 'ml-auto '}shrink-0 hover:bg-neutral-800`} onClick={onRemove}>
          <XIcon className="h-3.5 w-3.5" />
        </IconButton>
      )}
    </div>
  );
}
