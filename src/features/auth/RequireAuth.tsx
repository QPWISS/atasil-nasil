import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, session, account } = useAuth();
  const location = useLocation();

  if (loading) return <p className="auth-muted">جارٍ التحميل…</p>;
  if (!session) return <Navigate to="/login" replace />;
  if (account?.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}
