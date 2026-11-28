import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { prefersReducedMotion } from '../../lib/completionFeedback';

export interface PageSectionLink {
  /** id of the element on the page (with tabIndex={-1} to receive focus). */
  id: string;
  label: string;
}

// The navbar is sticky: without this margin the title was hidden underneath.
const SECTION_ANCHOR_CLASS = 'scroll-mt-24 outline-none';

/** Wraps a part of the page so the index can jump to it. */
export function SectionAnchor({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id} tabIndex={-1} className={SECTION_ANCHOR_CLASS}>
      {children}
    </div>
  );
}

// Which of the sections is at the top of the screen, to mark it in the index.
function useActiveSection(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join(',');

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const elements = key
      .split(',')
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    if (elements.length === 0) return undefined;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        // The first (in page order) of those in the top band.
        const first = elements.find((element) => visible.has(element.id));
        if (first) setActive(first.id);
      },
      { rootMargin: '-96px 0px -55% 0px' },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [key]);

  return active;
}

function jumpTo(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  // Focus moves along, so keyboard users continue from there.
  target.focus({ preventScroll: true });
  window.history.replaceState(window.history.state, '', `#${id}`);
}

// "On this page": the map within a long page (profile settings,
// legal pages), to jump to a part without scrolling blindly.
// 'row' is a strip of chips (swipes on phones, like "Works with");
// 'column' is a list for the side, with the current section marked.
export default function OnThisPage({
  items,
  layout = 'row',
  className = '',
}: {
  items: PageSectionLink[];
  layout?: 'row' | 'column';
  className?: string;
}) {
  const { t } = useI18n();
  const active = useActiveSection(items.map((item) => item.id));

  // Opening with #section in the address (shared link) goes straight there.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, []);

  if (layout === 'column') {
    return (
      <nav aria-label={t('map.onThisPage')} className={className}>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">{t('map.onThisPage')}</p>
        <ol className="space-y-0.5 border-l border-neutral-800 text-sm">
          {items.map((item) => {
            const isActive = item.id === active;
            return (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(event) => jumpTo(event, item.id)}
                  aria-current={isActive ? 'location' : undefined}
                  className={`-ml-px block border-l py-1 pl-3 transition-colors hover:text-white ${
                    isActive ? 'border-violet-400 text-white' : 'border-transparent text-neutral-400'
                  }`}
                >
                  {item.label}
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
    );
  }

  return (
    <nav
      aria-label={t('map.onThisPage')}
      className={`-mx-4 flex min-w-0 max-w-full items-center gap-2 overflow-x-auto px-4 text-sm sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 ${className}`}
    >
      <span className="shrink-0 text-neutral-500">{t('map.onThisPage')}</span>
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <a
            key={item.id}
            href={`#${item.id}`}
            onClick={(event) => jumpTo(event, item.id)}
            aria-current={isActive ? 'location' : undefined}
            className={`shrink-0 whitespace-nowrap pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center rounded-full border px-3 py-1 transition-colors hover:border-violet-500/60 hover:text-white ${
              isActive ? 'border-violet-500/60 bg-violet-500/10 text-white' : 'border-neutral-800 bg-neutral-900 text-neutral-300'
            }`}
          >
            {item.label}
          </a>
        );
      })}
    </nav>
  );
}
