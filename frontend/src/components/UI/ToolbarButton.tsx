import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ToolbarButtonTone = 'neutral' | 'muted' | 'danger';
type ToolbarButtonSize = 'sm' | 'md';

interface ToolbarButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> {
  tone?: ToolbarButtonTone;
  // 'sm': compact bars (Notebook canvas); 'md': actions at the top of a
  // page (Import, CSV, Print... on the Dashboard).
  size?: ToolbarButtonSize;
  // When set, the button is a switch (aria-pressed) and turns violet when on.
  pressed?: boolean;
  children: ReactNode;
}

const TONE_CLASS: Record<ToolbarButtonTone, string> = {
  neutral: 'text-neutral-300',
  muted: 'text-neutral-400 hover:text-neutral-200',
  danger: 'text-red-400',
};

const SIZE_CLASS: Record<ToolbarButtonSize, string> = {
  sm: 'gap-1 px-2 py-1 text-xs pointer-coarse:min-h-11',
  md: 'gap-1.5 px-2.5 py-1.5 text-sm pointer-coarse:min-h-11',
};

// On: solid in compact bars, discreet in page actions.
const PRESSED_CLASS: Record<ToolbarButtonSize, string> = {
  sm: 'bg-violet-600 text-white',
  md: 'bg-violet-500/15 text-violet-200',
};

// Toolbar button (icon + text). It was repeated in ten places in the
// Notebook canvas and in the Dashboard actions with the same class list.
export default function ToolbarButton({
  tone = 'neutral',
  size = 'sm',
  pressed,
  className = '',
  type = 'button',
  children,
  ...rest
}: ToolbarButtonProps) {
  const stateClass = pressed ? PRESSED_CLASS[size] : `${TONE_CLASS[tone]} hover:bg-neutral-800`;

  return (
    <button
      type={type}
      aria-pressed={pressed}
      className={`press flex items-center rounded-md font-medium disabled:cursor-not-allowed disabled:opacity-40 ${SIZE_CLASS[size]} ${stateClass} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
