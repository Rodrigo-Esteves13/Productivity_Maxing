import { lazy } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

// Lazy here too (not just in AppRouter) so it suspends inside AppRouter's
// existing <Suspense> boundary without needing to thread the lazy
// component through as a prop. An authenticated user hitting "/" only
// ever takes the <Navigate to="/dashboard" /> branch below - this import
// only actually resolves for a logged-out visitor.
const Home = lazy(() => import('../pages/Home'));

export default function RootRedirect() {
  const { isAuthenticated, isAuthLoading } = useAuth();

  if (isAuthLoading) {
    return null;
  }

  // Authenticated -> goes straight to the dashboard, as before.
  // Not authenticated -> shows the public homepage (real content at "/", not
  // a redirect: required for Google to be able to crawl/verify the
  // homepage in the OAuth brand verification process).
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : <Home />;
}
