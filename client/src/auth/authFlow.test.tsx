import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '../api/queryClient';
import { routes } from '../routes';
import { mockApi } from '../test/mockApi';

const ALICE = { id: 'u1', email: 'alice@draftspace.test', name: 'Alice Johnson' };
const UNAUTHORIZED = { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Please sign in to continue' } } };

function renderApp(initialPath: string) {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** A tiny fake auth server: tracks whether a session exists. */
function fakeAuthServer() {
  let signedIn = false;
  return mockApi({
    'GET /api/auth/me': () => (signedIn ? { status: 200, body: { user: ALICE } } : UNAUTHORIZED),
    'POST /api/auth/login': (body) => {
      const { email, password } = body as { email: string; password: string };
      if (email === ALICE.email && password === 'right-password') {
        signedIn = true;
        return { status: 200, body: { user: ALICE } };
      }
      return { status: 401, body: { error: { code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password' } } };
    },
    'POST /api/auth/logout': () => {
      signedIn = false;
      return { status: 204 };
    },
  });
}

describe('authentication flow', () => {
  it('redirects signed-out users to the login page', async () => {
    fakeAuthServer();
    const router = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Sign in to DraftSpace' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('shows an error for invalid credentials', async () => {
    fakeAuthServer();
    renderApp('/login');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email'), ALICE.email);
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Incorrect email or password');
  });

  it('signs in, returns to the originally requested page, and signs out', async () => {
    fakeAuthServer();
    const router = renderApp('/shared');
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText('Email'), ALICE.email);
    await user.type(screen.getByLabelText('Password'), 'right-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Shared with Me' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/shared');
    expect(screen.getByText(ALICE.name)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in to DraftSpace' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('sends signed-in users away from the login page', async () => {
    mockApi({ 'GET /api/auth/me': () => ({ status: 200, body: { user: ALICE } }) });
    const router = renderApp('/login');
    expect(await screen.findByRole('heading', { name: 'My Documents' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });

  it('fills the email field from the demo account list', async () => {
    fakeAuthServer();
    renderApp('/login');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'bob@draftspace.test' }));
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('bob@draftspace.test');
  });
});
