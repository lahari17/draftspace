import { Navigate, Outlet, useLocation } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { FullPageSpinner } from '../components/Spinner';
import { useCurrentUser } from './useAuth';

/** Renders child routes only for signed-in users; otherwise redirects to /login and remembers the target. */
export function RequireAuth() {
  const { data: user, isPending, isError, refetch } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <FullPageSpinner label="Loading DraftSpace…" />;
  if (isError) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <ErrorState message="We couldn't reach DraftSpace." onRetry={() => void refetch()} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}
