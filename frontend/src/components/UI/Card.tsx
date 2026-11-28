import type { ReactNode } from 'react';

interface CardProps {
  // Margens e layout extra (ex: 'mt-6', 'flex flex-col'); a casca vem daqui.
  className?: string;
  children: ReactNode;
}

const CARD_CLASS = 'bg-neutral-900/50 border border-neutral-800 rounded-xl p-4 sm:p-6';

// Common shell of the page cards (Focus, Schedule, Profile, ...): before
// there were 20 copies of the same class line. Dashboard cards use
// DashboardCard (more compact and with shadow).
export default function Card({ className = '', children }: CardProps) {
  return <div className={className ? `${CARD_CLASS} ${className}` : CARD_CLASS}>{children}</div>;
}
