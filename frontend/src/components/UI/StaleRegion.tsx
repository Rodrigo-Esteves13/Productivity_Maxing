import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/useI18n';

interface StaleRegionProps {
  // The content is from the previous period and the new one is still arriving.
  isStale: boolean;
  children: ReactNode;
}

// Keeps the old content on screen while the new one loads, without a
// skeleton. `inert` prevents any click or key on data that is no longer
// the chosen one. The opacity delay avoids a flash when the response is
// almost immediate (cache).
export default function StaleRegion({ isStale, children }: StaleRegionProps) {
  const { t } = useI18n();
  return (
    <div aria-busy={isStale}>
      <div role="status" className="pointer-events-none sticky top-20 z-30 h-0">
        {isStale && (
          <div className="flex justify-center">
            <span className="motion-page rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1 text-xs text-neutral-200 shadow-lg">
              {t('common.loading')}
            </span>
          </div>
        )}
      </div>
      <div
        inert={isStale}
        className={`transition-opacity duration-[var(--duration-quick)] ease-smooth-out ${isStale ? 'opacity-50 delay-150' : ''}`}
      >
        {children}
      </div>
    </div>
  );
}
