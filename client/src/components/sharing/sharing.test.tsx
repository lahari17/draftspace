import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DocumentDetail, DocumentSummary, Share } from '../../api/types';
import { mockApi, requestsTo } from '../../test/mockApi';
import { renderApp } from '../../test/renderApp';

const ALICE = { id: 'u1', email: 'alice@draftspace.test', name: 'Alice Johnson' };
const BOB = { id: 'u2', email: 'bob@draftspace.test', name: 'Bob Smith' };
const CAROL = { id: 'u3', email: 'carol@draftspace.test', name: 'Carol Davis' };
const ok = (body: unknown) => () => ({ status: 200, body });
const now = new Date().toISOString();

const summary = (o: Partial<DocumentSummary> = {}): DocumentSummary => ({
  id: 'd1',
  title: 'Team plan',
  createdAt: now,
  updatedAt: now,
  owner: ALICE,
  myRole: 'owner',
  shareCount: 0,
  ...o,
});

const detail = (o: Partial<DocumentDetail> = {}): DocumentDetail => ({
  id: 'd1',
  title: 'Team plan',
  createdAt: now,
  updatedAt: now,
  owner: ALICE,
  myRole: 'owner',
  version: 1,
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] },
  ...o,
});

/** Fake sharing backend for document d1 owned by Alice. */
function fakeSharingServer(initial: Share[] = []) {
  let shares = [...initial];
  const users = [BOB, CAROL];
  const fetchMock = mockApi({
    'GET /api/auth/me': ok({ user: ALICE }),
    'GET /api/documents?scope=owned': () => ({ status: 200, body: { documents: [summary({ shareCount: shares.length })] } }),
    'GET /api/documents/d1': ok({ document: detail() }),
    'GET /api/documents/d1/shares': () => ({ status: 200, body: { shares } }),
    'PUT /api/documents/d1/shares': (body) => {
      const { email, role } = body as { email: string; role: 'viewer' | 'editor' };
      if (email.toLowerCase() === ALICE.email) {
        return { status: 400, body: { error: { code: 'CANNOT_SHARE_WITH_SELF', message: 'You already own this document.', details: { field: 'email' } } } };
      }
      const user = users.find((u) => u.email === email.toLowerCase());
      if (!user) {
        return { status: 404, body: { error: { code: 'USER_NOT_FOUND', message: 'No DraftSpace account uses that email address.' } } };
      }
      const existing = shares.find((s) => s.user.id === user.id);
      const share = { user, role, createdAt: now };
      shares = existing ? shares.map((s) => (s.user.id === user.id ? share : s)) : [...shares, share];
      return { status: existing ? 200 : 201, body: { share } };
    },
    [`DELETE /api/documents/d1/shares/${BOB.id}`]: () => {
      shares = shares.filter((s) => s.user.id !== BOB.id);
      return { status: 204 };
    },
  });
  return fetchMock;
}

async function openShareDialogFromDashboard() {
  const user = userEvent.setup();
  renderApp('/');
  await user.click(await screen.findByRole('button', { name: 'Share “Team plan”' }));
  const dialog = await screen.findByRole('dialog', { name: 'Share “Team plan”' });
  return { user, dialog };
}

describe('share dialog', () => {
  it('shows the owner and an empty state when nobody else has access', async () => {
    fakeSharingServer();
    const { dialog } = await openShareDialogFromDashboard();
    expect(within(dialog).getByText('Alice Johnson')).toBeTruthy();
    expect(within(dialog).getByText('Owner')).toBeTruthy();
    expect(await within(dialog).findByText('Only you have access to this document.')).toBeTruthy();
  });

  it('shares with a user by email and role', async () => {
    const fetchMock = fakeSharingServer();
    const { user, dialog } = await openShareDialogFromDashboard();

    await user.type(within(dialog).getByLabelText('Add people by email'), 'Carol@DraftSpace.test');
    await user.selectOptions(within(dialog).getByLabelText('Access level'), 'editor');
    await user.click(within(dialog).getByRole('button', { name: 'Share' }));

    expect(await within(dialog).findByText('Carol Davis')).toBeTruthy();
    expect(requestsTo(fetchMock, 'PUT /api/documents/d1/shares')).toEqual([{ email: 'Carol@DraftSpace.test', role: 'editor' }]);
    expect(((within(dialog).getByLabelText('Access level for Carol Davis')) as HTMLSelectElement).value).toBe('editor');
    expect(await screen.findByText('Shared with Carol Davis as an editor')).toBeTruthy();
    expect((within(dialog).getByLabelText('Add people by email') as HTMLInputElement).value).toBe('');
  });

  it('explains why sharing failed for unknown emails and self-sharing', async () => {
    fakeSharingServer();
    const { user, dialog } = await openShareDialogFromDashboard();
    const input = within(dialog).getByLabelText('Add people by email');

    await user.type(input, 'nobody@draftspace.test');
    await user.click(within(dialog).getByRole('button', { name: 'Share' }));
    expect(await within(dialog).findByText('No DraftSpace account uses that email address.')).toBeTruthy();

    await user.clear(input);
    await user.type(input, ALICE.email);
    await user.click(within(dialog).getByRole('button', { name: 'Share' }));
    expect(await within(dialog).findByText('You already own this document.')).toBeTruthy();
  });

  it('validates the email before sending', async () => {
    const fetchMock = fakeSharingServer();
    const { user, dialog } = await openShareDialogFromDashboard();
    await user.type(within(dialog).getByLabelText('Add people by email'), 'not-an-email');
    await user.click(within(dialog).getByRole('button', { name: 'Share' }));
    expect(within(dialog).getByText('Enter a valid email address')).toBeTruthy();
    expect(requestsTo(fetchMock, 'PUT /api/documents/d1/shares')).toHaveLength(0);
  });

  it('changes a collaborator’s role and removes access', async () => {
    const fetchMock = fakeSharingServer([{ user: BOB, role: 'viewer', createdAt: now }]);
    const { user, dialog } = await openShareDialogFromDashboard();

    const roleSelect = await within(dialog).findByLabelText('Access level for Bob Smith');
    await user.selectOptions(roleSelect, 'editor');
    await waitFor(() =>
      expect(requestsTo(fetchMock, 'PUT /api/documents/d1/shares')).toEqual([{ email: BOB.email, role: 'editor' }]),
    );
    expect(await screen.findByText('Bob Smith is now an editor')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Remove access for Bob Smith' }));
    await waitFor(() => expect(within(dialog).queryByText('Bob Smith')).toBeNull());
    expect(within(dialog).getByText('Only you have access to this document.')).toBeTruthy();
    expect(await screen.findByText("Removed Bob Smith's access")).toBeTruthy();
  });

  it('is available to the owner from the editor', async () => {
    fakeSharingServer([{ user: BOB, role: 'viewer', createdAt: now }]);
    const user = userEvent.setup();
    renderApp('/documents/d1');
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    const dialog = await screen.findByRole('dialog', { name: 'Share “Team plan”' });
    expect(await within(dialog).findByText('Bob Smith')).toBeTruthy();
  });
});

describe('shared documents for collaborators', () => {
  it('editors and viewers do not see the Share button in the editor', async () => {
    for (const role of ['editor', 'viewer'] as const) {
      mockApi({
        'GET /api/auth/me': ok({ user: BOB }),
        'GET /api/documents/d1': ok({ document: detail({ myRole: role }) }),
      });
      renderApp('/documents/d1');
      expect(((await screen.findByLabelText('Document title')) as HTMLInputElement).value).toBe('Team plan');
      expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
      expect(screen.getByText(/Owned by Alice Johnson/)).toBeTruthy();
      document.body.innerHTML = '';
    }
  });

  it('lets a collaborator leave a shared document from the dashboard', async () => {
    let docs = [summary({ myRole: 'editor', shareCount: 1 })];
    const fetchMock = mockApi({
      'GET /api/auth/me': ok({ user: BOB }),
      'GET /api/documents?scope=shared': () => ({ status: 200, body: { documents: docs } }),
      [`DELETE /api/documents/d1/shares/${BOB.id}`]: () => {
        docs = [];
        return { status: 204 };
      },
    });
    const user = userEvent.setup();
    renderApp('/shared');

    expect(screen.queryByRole('button', { name: 'Share “Team plan”' })).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Leave “Team plan”' }));
    const dialog = screen.getByRole('dialog', { name: 'Leave shared document?' });
    await user.click(within(dialog).getByRole('button', { name: 'Leave' }));

    expect(await screen.findByRole('heading', { name: 'Nothing shared with you yet' })).toBeTruthy();
    expect(requestsTo(fetchMock, `DELETE /api/documents/d1/shares/${BOB.id}`)).toHaveLength(1);
  });

  it('shows how many people an owned document is shared with', async () => {
    fakeSharingServer([{ user: BOB, role: 'viewer', createdAt: now }, { user: CAROL, role: 'editor', createdAt: now }]);
    renderApp('/');
    expect((await screen.findAllByText('Shared with 2')).length).toBeGreaterThan(0);
  });

  it('warns an editor whose access was removed while editing', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: BOB }),
      'GET /api/documents/d1': ok({ document: detail({ myRole: 'editor' }) }),
      'PATCH /api/documents/d1': () => ({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Document not found' } } }),
    });
    const user = userEvent.setup();
    renderApp('/documents/d1');
    const content = await screen.findByLabelText('Document content');
    await user.click(content.querySelector('p')!);
    await user.selectOptions(screen.getByLabelText('Text style'), 'h1');
    await user.keyboard('{Control>}s{/Control}');

    expect((await screen.findByRole('alert')).textContent).toContain('edit access to this document was removed');
  });

  async function saveAndFailWith(status: number, error: { code: string; message: string }) {
    mockApi({
      'GET /api/auth/me': ok({ user: BOB }),
      'GET /api/documents/d1': ok({ document: detail({ myRole: 'editor' }) }),
      'PATCH /api/documents/d1': () => ({ status, body: { error } }),
    });
    const user = userEvent.setup();
    renderApp('/documents/d1');
    const content = await screen.findByLabelText('Document content');
    await user.click(content.querySelector('p')!);
    await user.selectOptions(screen.getByLabelText('Text style'), 'h1');
    await user.keyboard('{Control>}s{/Control}');
    await screen.findByText(/Couldn’t save|Not saved/, undefined, { timeout: 5000 }).catch(() => undefined);
  }

  it('warns an editor who was downgraded to viewer (403 FORBIDDEN)', async () => {
    await saveAndFailWith(403, { code: 'FORBIDDEN', message: 'You have view-only access to this document' });
    expect((await screen.findByRole('alert')).textContent).toContain('edit access to this document was removed');
  });

  it('treats other 403s (e.g. a rejected cross-origin request) as a retryable save error, not lost access', async () => {
    await saveAndFailWith(403, { code: 'BAD_ORIGIN', message: 'Cross-origin request rejected' });
    expect(await screen.findByText('Couldn’t save')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByText(': Cross-origin request rejected')).toBeTruthy(); // explained to screen readers
    expect(screen.queryByText(/edit access to this document was removed/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reload document' })).toBeNull();
  });

  it('treats server errors as a retryable save error, not lost access', async () => {
    await saveAndFailWith(500, { code: 'INTERNAL', message: 'Something went wrong. Please try again.' });
    expect(await screen.findByText('Couldn’t save')).toBeTruthy();
    expect(screen.queryByText(/edit access to this document was removed/)).toBeNull();
  });
});
