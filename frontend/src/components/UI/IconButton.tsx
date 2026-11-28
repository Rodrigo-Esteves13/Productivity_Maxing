import type { ButtonHTMLAttributes, ReactNode } from 'react';

type IconButtonTone = 'neutral' | 'danger';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  // Required: an icon-only button has no name for screen readers.
  label: string;
  tone?: IconButtonTone;
  children: ReactNode;
}

const TONE_CLASS: Record<IconButtonTone, string> = {
  neutral: 'hover:text-white',
  danger: 'hover:text-red-400',
};

export default function IconButton({
  label,
  tone = 'neutral',
  className = '',
  type = 'button',
  children,
  ...rest
}: IconButtonProps) {
  // Base color only when the caller does not bring its own (two text colors
  // on the same element would depend on the order of the generated CSS).
  const baseColor = /(^|\s)text-(neutral|violet|red|amber|white)/.test(className) ? '' : 'text-neutral-500';
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`press inline-flex min-h-10 min-w-10 pointer-coarse:min-h-11 pointer-coarse:min-w-11 items-center justify-center ${baseColor} p-2 rounded-md hover:bg-neutral-800/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400 disabled:opacity-50 ${TONE_CLASS[tone]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
