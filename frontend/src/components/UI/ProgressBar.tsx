type ProgressBarThickness = 'sm' | 'md';

interface ProgressBarProps {
  // 0 to 100. Values outside the range or NaN are clamped to the limits.
  percent: number;
  // Background class of the filled part (e.g. 'bg-amber-500').
  fillClassName?: string;
  // Color coming from data (e.g. color of an area); wins over fillClassName.
  fillColor?: string;
  thickness?: ProgressBarThickness;
  // Without label the bar is decorative (the text next to it already says the value).
  label?: string;
  // 'meter' for a value on a scale (e.g. a probability), 'progressbar' for progress.
  semantics?: 'progressbar' | 'meter';
  className?: string;
}

const THICKNESS_CLASS: Record<ProgressBarThickness, string> = {
  sm: 'h-1.5',
  md: 'h-2',
};

const DEFAULT_FILL_CLASS = 'bg-violet-500';

function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

// Single progress bar of the app. Before, each card repeated the same
// div with height, corners and overflow, and only some had
// role="progressbar".
export default function ProgressBar({
  percent,
  fillClassName = DEFAULT_FILL_CLASS,
  fillColor,
  thickness = 'sm',
  label,
  semantics = 'progressbar',
  className = '',
}: ProgressBarProps) {
  const value = clampPercent(percent);
  const accessibility = label
    ? { role: semantics, 'aria-valuenow': Math.round(value), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label }
    : { 'aria-hidden': true };

  return (
    <div
      className={`${THICKNESS_CLASS[thickness]} rounded-full bg-neutral-800 overflow-hidden ${className}`}
      {...accessibility}
    >
      <div
        className={`h-full transition-[width] duration-[var(--duration-slow)] ease-smooth-out ${fillClassName}`}
        style={{ width: `${value}%`, ...(fillColor && { backgroundColor: fillColor }) }}
      />
    </div>
  );
}
