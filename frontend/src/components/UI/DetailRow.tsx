import type { ReactNode } from 'react';

interface DetailRowProps {
  label: string;
  children: ReactNode;
}

export default function DetailRow({ label, children }: DetailRowProps) {
  return (
    // first:pt-0 removes the top padding only on the first item to align with the header!
    <div className="flex flex-col gap-0.5 py-3 border-b border-neutral-800 last:border-b-0 first:pt-0">
      <span className="text-xs font-semibold text-neutral-500 uppercase tracking-wide">
        {label}
      </span>
      <div className="text-sm text-neutral-200">{children}</div>
    </div>
  );
}
