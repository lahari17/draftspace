import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useCurrentUser, useLogout } from '../auth/useAuth';
import { Button } from './Button';
import { Logo } from './Logo';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue-600 ${
    isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`;

/** Shell for signed-in pages: header with navigation and the user's account controls. */
export function AppLayout() {
  const { data: user } = useCurrentUser();
  const logout = useLogout();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout.mutate(undefined, { onSettled: () => void navigate('/login', { replace: true }) });
  };

  return (
    <div className="min-h-screen">
      <SkipLink>Skip to content</SkipLink>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-blue-600">
            <Logo />
            <span className="text-lg font-semibold tracking-tight text-slate-900">DraftSpace</span>
          </Link>

          <nav aria-label="Documents" className="flex items-center gap-1">
            <NavLink to="/" end className={tabClass}>
              My Documents
            </NavLink>
            <NavLink to="/shared" className={tabClass}>
              Shared with Me
            </NavLink>
          </nav>

          <div className="ml-auto flex items-center gap-3">
            {user && (
              <div className="hidden text-right sm:block">
                <p className="text-sm font-medium text-slate-900">{user.name}</p>
                <p className="text-xs text-slate-500">{user.email}</p>
              </div>
            )}
            <Button variant="secondary" onClick={handleLogout} loading={logout.isPending}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 focus:outline-none sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
