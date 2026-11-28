import { useLocation, useSearchParams } from 'react-router-dom';
import Breadcrumbs from '../UI/Breadcrumbs';
import RelatedLinks from './RelatedLinks';
import { useAuth } from '../../context/useAuth';
import { useI18n } from '../../i18n/useI18n';
import { pageChain, sitePage } from '../../lib/siteMap';

// Top of each main page: the trail (section with its siblings / parent /
// page) and, beside it, which pages it works with. Everything comes from the map, so
// no page has to remember to add it. Sub-pages (a classGroup, a friend's
// profile) have their own Breadcrumbs.
export default function PageTrail() {
  const { t } = useI18n();
  const { isAuthenticated } = useAuth();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const page = sitePage(pathname);
  if (!page) return null;

  const chain = pageChain(page);
  const tab = params.get('tab');
  const tabKey = tab ? page.tabs?.[tab] : undefined;
  const items = chain.map((p, index) => ({
    label: t(p.labelKey),
    // The page itself is only a link when there is a tab after it.
    to: index < chain.length - 1 || tabKey ? p.path : undefined,
  }));
  if (tabKey) items.push({ label: t(tabKey), to: undefined });
  return (
    <div className="print-hide mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <Breadcrumbs
        className=""
        section={page.section}
        items={items}
      />
      {/* Without a session (legal pages, Pads) the links only led to login. */}
      {isAuthenticated && page.related && page.related.length > 0 && (
        <RelatedLinks links={page.related} className="" />
      )}
    </div>
  );
}
