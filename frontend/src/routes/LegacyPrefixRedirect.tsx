import { Navigate, useLocation } from 'react-router-dom';

interface Props {
  from: string;
  to: string;
}

// Swaps the prefix of an old path for the new one, keeping the rest, the query
// (?code=...) and the hash. For renamed URLs already in circulation (invites,
// notifications, bookmarks).
export default function LegacyPrefixRedirect({ from, to }: Props) {
  const { pathname, search, hash } = useLocation();
  const rest = pathname.startsWith(from) ? pathname.slice(from.length) : '';
  return <Navigate to={`${to}${rest}${search}${hash}`} replace />;
}
