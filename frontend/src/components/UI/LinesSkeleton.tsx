import Skeleton from './Skeleton';
import { useI18n } from '../../i18n/useI18n';

// Fixed widths (static classes so Tailwind can find them).
const WIDTHS = ['w-full', 'w-5/6', 'w-2/3'];

// Text/list placeholder for inside cards and sections. Replaces the
// "Loading..." text: shows the shape of the content and keeps the height
// stable.
export default function LinesSkeleton({ lines = 3, className = '' }: { lines?: number; className?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className={`space-y-2.5 py-2 ${className}`}>
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={`h-4 ${WIDTHS[i % WIDTHS.length]}`} />
      ))}
    </div>
  );
}
