import CountBadge from './CountBadge';
import { useActiveIndicator } from '../../hooks/useActiveIndicator';

export interface TabBarItem<T extends string> {
  value: T;
  label: string;
  /** Discreet number on the side ("Amigos 4"). */
  count?: number;
  /** Highlighted number: things awaiting a response. */
  alert?: number;
  alertLabel?: string;
}

interface TabBarProps<T extends string> {
  items: TabBarItem<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}

// Tabs of a page (role=tablist). On narrow screens it scrolls
// horizontally instead of wrapping into several lines. The underline of
// the active tab slides between tabs.
export default function TabBar<T extends string>({ items, value, onChange, label, className = '' }: TabBarProps<T>) {
  const { containerRef, rect } = useActiveIndicator<HTMLDivElement>(value);
  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={label}
      className={`relative -mx-4 flex gap-1 overflow-x-auto border-b border-neutral-800 px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active}
            onClick={() => onChange(item.value)}
            className={`-mb-px flex shrink-0 items-center gap-1.5 pointer-coarse:min-h-11 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? `text-white ${rect ? 'border-transparent' : 'border-violet-500'}`
                : 'border-transparent text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
            }`}
          >
            {item.label}
            {item.alert ? (
              <CountBadge count={item.alert} label={item.alertLabel ?? String(item.alert)} />
            ) : item.count ? (
              <span className="text-xs tabular-nums text-neutral-500">{item.count}</span>
            ) : null}
          </button>
        );
      })}
      {rect && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 bg-violet-500 transition-[translate,width] duration-[var(--duration-fast)] ease-smooth-out"
          style={{ width: rect.width, translate: `${rect.x}px 0` }}
        />
      )}
    </div>
  );
}
