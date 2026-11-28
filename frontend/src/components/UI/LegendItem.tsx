import type { ReactNode } from 'react';

interface LegendItemProps {
  // Background class of the dot (e.g. 'bg-violet-500'), same as the bar/series.
  dotClassName: string;
  children: ReactNode;
}

// Chart legend row: color dot + text.
export default function LegendItem({ dotClassName, children }: LegendItemProps) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${dotClassName}`} />
      {children}
    </span>
  );
}
