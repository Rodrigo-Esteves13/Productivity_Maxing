import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../context/useAuth';

interface PrivateRouteProps {
  children: ReactNode;
}

export default function PrivateRoute({ children }: PrivateRouteProps) {
  const { isAuthenticated, isAuthLoading } = useAuth();
  const location = useLocation();

  // While we do not yet know whether the session cookie is valid, we do not
  // kick anyone out: only when the check (GET /auth/csrf) finishes.
  if (isAuthLoading) {
    return null;
  }

  // Stores where the user wanted to go (e.g. a task pack link): Login
  // only accepts paths of the site itself (isSafeRedirectPath).
  const redirect = encodeURIComponent(location.pathname + location.search);
  return isAuthenticated ? children : <Navigate to={`/login?redirect=${redirect}`} replace />;
}
