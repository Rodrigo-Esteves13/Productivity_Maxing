import type { ReactNode } from 'react';

export type CardTone = 'neutral' | 'warning' | 'danger';

const BORDER_CLASS: Record<CardTone, string> = {
  neutral: 'border-neutral-800',
  warning: 'border-amber-900/50',
  danger: 'border-red-900/50',
};

const HEADING_CLASS: Record<CardTone, string> = {
  neutral: 'text-neutral-500',
  warning: 'text-amber-400',
  danger: 'text-red-400',
};

interface DashboardCardProps {
  tone?: CardTone;
  // Flex column card so that <CardBody> can take up (and center the
  // content in) the space left over when MasonryGrid stretches the card.
  fillBody?: boolean;
  // Margins and layout extras (e.g. 'mb-6'); the rest comes from the component.
  className?: string;
  children: ReactNode;
}

// Single shell of the Dashboard cards: background, border, corners and shadow.
export default function DashboardCard({ tone = 'neutral', fillBody = false, className = '', children }: DashboardCardProps) {
  return (
    <div
      className={`bg-neutral-900/50 border ${BORDER_CLASS[tone]} rounded-xl p-4 shadow-xl ${fillBody ? 'flex flex-col' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

interface CardHeadingProps {
  tone?: CardTone;
  className?: string;
  children: ReactNode;
}

// Small uppercase title at the top of a card (accepts an icon).
// h2 and not <p>: the title of each card appears in the screen reader
// heading list, below the page h1.
export function CardHeading({ tone = 'neutral', className = '', children }: CardHeadingProps) {
  return (
    <h2 className={`text-xs uppercase tracking-wide ${HEADING_CLASS[tone]} flex items-center gap-1.5 ${className}`}>
      {children}
    </h2>
  );
}

// Body of a card with charts: takes up what is left of the card and
// centers the content vertically, instead of leaving it stuck to the top
// with a gap below. Only has effect on cards with fillBody.
export function CardBody({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`flex flex-1 flex-col justify-center ${className}`}>{children}</div>;
}
