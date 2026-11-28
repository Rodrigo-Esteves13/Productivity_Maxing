import type { ReactNode } from 'react';

interface EmptyStateProps {
  message: string;
  // 'card': its own box, for when the empty list is the page content.
  // 'inline': just the text, to go inside a card that already has a border
  // (a box inside the box would only take up space).
  variant?: 'card' | 'inline';
  // The next step (a link to where the empty state gets solved), below the text.
  action?: ReactNode;
}

const VARIANT_CLASS: Record<NonNullable<EmptyStateProps['variant']>, string> = {
  card: 'p-8 text-center bg-neutral-900/50 border border-neutral-800 rounded-xl text-neutral-400',
  inline: 'py-3 text-center text-sm text-neutral-500',
};

export default function EmptyState({ message, variant = 'card', action }: EmptyStateProps) {
  return (
    <div className={VARIANT_CLASS[variant]}>
      <p>{message}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
