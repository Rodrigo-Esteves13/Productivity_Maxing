import { useId, type SelectHTMLAttributes } from 'react';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

export default function Select({ label, id, className = '', ...rest }: SelectProps) {
  // Same fallback as Input.tsx: without id, the label htmlFor pointed to
  // nothing and the screen reader announced the select without a name
  // (Finance, Wellbeing...).
  const generatedId = useId();
  const resolvedId = id ?? generatedId;
  // `appearance-none` removes the native browser arrow. With
  // `color-scheme: dark` set globally, some browsers (Chrome/Edge) draw
  // the <select> with their own dark "theme" that includes its own arrow,
  // which resulted in two arrows overlapping/stuck to the text. We draw
  // our own arrow in SVG so you have full control over the look, the same
  // in all browsers.
  const field = (
    <div className="relative">
      <select
        id={resolvedId}
        className={`w-full appearance-none border border-neutral-700 bg-neutral-900 text-white rounded-lg pl-3 pr-9 py-2.5 text-base transition-[border-color,box-shadow] duration-[var(--duration-quick)] ease-smooth-out hover:border-neutral-600 focus:outline-none focus:ring-2 focus:ring-violet-600/50 focus:border-violet-500 disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
        {...rest}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400"
      >
        <path d="M5 7.5L10 12.5L15 7.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );

  if (!label) return field;

  return (
    <div>
      <label htmlFor={resolvedId} className="block text-sm font-medium text-neutral-300 mb-1">
        {label}
      </label>
      {field}
    </div>
  );
}
