import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { isApiError } from '../api/client';
import { useCurrentUser, useLogin } from '../auth/useAuth';
import { Button } from '../components/Button';
import { Logo } from '../components/Logo';
import { FullPageSpinner } from '../components/Spinner';
import { TextField } from '../components/TextField';

const DEMO_ACCOUNTS = ['alice@draftspace.test', 'bob@draftspace.test', 'carol@draftspace.test'];

/** Only allow redirects back to in-app paths. */
function safeRedirect(from: unknown): string {
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
}

export function LoginPage() {
  const { data: user, isPending } = useCurrentUser();
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = safeRedirect((location.state as { from?: unknown } | null)?.from);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  if (isPending) return <FullPageSpinner label="Loading DraftSpace…" />;
  if (user) return <Navigate to={redirectTo} replace />;

  const fieldErrors = isApiError(login.error) ? login.error.fieldErrors() : {};
  const formError =
    login.error && Object.keys(fieldErrors).length === 0
      ? login.error.message || 'Sign-in failed. Please try again.'
      : undefined;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => void navigate(redirectTo, { replace: true }) });
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo className="h-12 w-12" />
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in to DraftSpace</h1>
          <p className="text-sm text-slate-600">Create, edit and share documents with your team.</p>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
          aria-describedby={formError ? 'login-error' : undefined}
        >
          {formError && (
            <div id="login-error" role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
              {formError}
            </div>
          )}
          <TextField
            label="Email"
            type="email"
            name="email"
            autoComplete="username"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
          />
          <TextField
            label="Password"
            type="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          <Button type="submit" className="w-full" loading={login.isPending}>
            {login.isPending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <section aria-labelledby="demo-heading" className="mt-6 rounded-lg bg-slate-100 p-4 text-sm text-slate-600">
          <h2 id="demo-heading" className="mb-1 font-medium text-slate-800">
            Demo accounts
          </h2>
          <p className="mb-2">Sign in with one of the seeded accounts using the password provided with this deployment:</p>
          <ul className="space-y-0.5 font-mono text-xs">
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account}>
                <button
                  type="button"
                  className="rounded text-blue-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-blue-600"
                  onClick={() => setEmail(account)}
                >
                  {account}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
