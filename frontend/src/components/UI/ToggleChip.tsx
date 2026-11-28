import type { ReactNode } from 'react';

type ToggleChipSize = 'sm' | 'md';

interface ToggleChipProps {
  pressed: boolean;
  onClick: () => void;
  size?: ToggleChipSize;
  disabled?: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}

const SIZE_CLASS: Record<ToggleChipSize, string> = {
  sm: 'px-2.5',
  md: 'px-3',
};

// Botao-pilula com estado ligado/desligado (dias da semana, modos...).
// aria-pressed diz a leitores de ecra qual esta ativo.
export default function ToggleChip({
  pressed,
  onClick,
  size = 'md',
  disabled = false,
  title,
  className = '',
  children,
}: ToggleChipProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`press ${SIZE_CLASS[size]} min-h-10 pointer-coarse:min-h-11 pointer-coarse:min-w-11 py-1.5 rounded-lg text-sm border disabled:cursor-not-allowed disabled:opacity-40 ${
        pressed
          ? 'border-violet-500 bg-violet-600/20 text-white'
          : 'border-neutral-700 text-neutral-400 hover:border-neutral-500 hover:text-white'
      } ${className}`}
    >
      {children}
    </button>
  );
}
