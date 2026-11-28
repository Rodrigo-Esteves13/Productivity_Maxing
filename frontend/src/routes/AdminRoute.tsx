import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

export default function AdminRoute() {
  // The JWT is no longer readable by JS (HttpOnly cookie), so the role comes from the
  // user loaded in AuthContext through /auth/me, and not from decoding the
  // token by hand.
  const { isAuthenticated, isAuthLoading, user, isLoadingUser } = useAuth();

  if (isAuthLoading || isLoadingUser) {
    return null;
  }

  // If not logged in, kicks out to the Login page
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // If logged in but NOT ADMIN, kicks out to the Dashboard
  if (user?.role !== 'ADMIN') {
    return <Navigate to="/dashboard" replace />;
  }

  // If both checks passed (authenticated and ADMIN), lets through
  return <Outlet />;
}
