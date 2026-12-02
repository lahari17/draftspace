import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DocumentDetail, DocumentSummary } from '../api/types';
import { mockApi, requestsTo } from '../test/mockApi';
import { renderApp } from '../test/renderApp';

const ALICE = { id: 'u1', email: 'alice@draftspace.test', name: 'Alice Johnson' };
const BOB = { id: 'u2', email: 'bob@draftspace.test', name: 'Bob Smith' };
const ok = (body: unknown) => () => ({ status: 200, body });

const summary = (overrides: Partial<DocumentSummary>): DocumentSummary => ({
  id: 'd1',
  title: 'Doc',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  owner: ALICE,
  myRole: 'owner',
  shareCount: 0,
  ...overrides,
});

const detail = (overrides: Partial<DocumentDetail>): DocumentDetail => ({
  id: 'd1',
  title: 'Doc',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  owner: ALICE,
  myRole: 'owner',
  version: 3,
  content: {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Project plan' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }] },
    ],
  },
  ...overrides,
});

describe('dashboard', () => {
  it('shows an empty state with a create button', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents?scope=owned': ok({ documents: [] }) });
    renderApp('/');
    expect(await screen.findByRole('heading', { name: 'No documents yet' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /New document/ })).toHaveLength(2);
  });

  it('lists documents and filters them by title', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': ok({
        documents: [summary({ id: 'd1', title: 'Roadmap' }), summary({ id: 'd2', title: 'Meeting notes' })],
      }),
    });
    renderApp('/');
    expect(await screen.findByRole('link', { name: 'Roadmap' })).toBeTruthy();
    expect(screen.getByText('2 documents')).toBeTruthy();

    await userEvent.setup().type(screen.getByLabelText('Search documents by title'), 'meet');
    expect(screen.queryByRole('link', { name: 'Roadmap' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Meeting notes' }).getAttribute('href')).toBe('/documents/d2');
  });

  it('creates a document and opens it in the editor', async () => {
    const created = detail({ id: 'new1', title: 'Untitled document', version: 1, content: { type: 'doc', content: [{ type: 'paragraph' }] } });
    mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': ok({ documents: [] }),
      'POST /api/documents': () => ({ status: 201, body: { document: created } }),
      'GET /api/documents/new1': ok({ document: created }),
    });
    const router = renderApp('/');
    const [button] = await screen.findAllByRole('button', { name: /New document/ });
    await userEvent.setup().click(button!);

    await waitFor(() => expect(router.state.location.pathname).toBe('/documents/new1'));
    expect(((await screen.findByLabelText('Document title')) as HTMLInputElement).value).toBe('Untitled document');
  });

  it('renames a document from the list', async () => {
    let title = 'Old title';
    const fetchMock = mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': () => ({ status: 200, body: { documents: [summary({ id: 'd1', title })] } }),
      'PATCH /api/documents/d1': (body) => {
        title = (body as { title: string }).title;
        return { status: 200, body: { document: { id: 'd1', title, version: 1, updatedAt: new Date().toISOString(), myRole: 'owner' } } };
      },
    });
    renderApp('/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Rename “Old title”' }));

    const dialog = screen.getByRole('dialog', { name: 'Rename document' });
    const input = within(dialog).getByLabelText('Title');
    await user.clear(input);
    await user.type(input, 'New title');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('link', { name: 'New title' })).toBeTruthy();
    expect(requestsTo(fetchMock, 'PATCH /api/documents/d1')).toEqual([{ title: 'New title' }]);
    expect(await screen.findByText('Document renamed')).toBeTruthy();
  });

  it('deletes a document after confirmation', async () => {
    let docs = [summary({ id: 'd1', title: 'Old draft' })];
    const fetchMock = mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': () => ({ status: 200, body: { documents: docs } }),
      'DELETE /api/documents/d1': () => {
        docs = [];
        return { status: 204 };
      },
    });
    renderApp('/');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Delete “Old draft”' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete document?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('heading', { name: 'No documents yet' })).toBeTruthy();
    expect(requestsTo(fetchMock, 'DELETE /api/documents/d1')).toHaveLength(1);
  });

  it('shows shared documents with their owner and role, without owner-only actions', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: BOB }),
      'GET /api/documents?scope=shared': ok({
        documents: [summary({ id: 'd1', title: 'Team plan', owner: ALICE, myRole: 'viewer' })],
      }),
    });
    renderApp('/shared');
    expect(await screen.findByRole('link', { name: 'Team plan' })).toBeTruthy();
    expect(screen.getAllByText('View only').length).toBeGreaterThan(0);
    expect(screen.getByText('Alice Johnson')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rename/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /New document/ })).toBeNull();
  });
});

describe('editor page', () => {
  it('opens a document with its title, formatted content and toolbar', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents/d1': ok({ document: detail({ id: 'd1', title: 'Plan' }) }) });
    renderApp('/documents/d1');

    expect(((await screen.findByLabelText('Document title')) as HTMLInputElement).value).toBe('Plan');
    const content = screen.getByLabelText('Document content');
    expect(content.querySelector('h1')?.textContent).toBe('Project plan');
    expect(content.querySelector('strong')?.textContent).toBe('Hello');
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(document.title).toBe('Plan – DraftSpace');
  });

  it('applies formatting from the toolbar and autosaves it', async () => {
    const fetchMock = mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents/d1': ok({ document: detail({ id: 'd1', version: 3 }) }),
      'PATCH /api/documents/d1': () => ({
        status: 200,
        body: { document: { id: 'd1', title: 'Doc', version: 4, updatedAt: new Date().toISOString(), myRole: 'owner' } },
      }),
    });
    renderApp('/documents/d1');
    const user = userEvent.setup();

    const content = await screen.findByLabelText('Document content');
    await user.click(content.querySelector('h1')!);
    await user.selectOptions(screen.getByLabelText('Text style'), 'h2');
    await waitFor(() => expect(content.querySelector('h2')?.textContent).toBe('Project plan'));
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    // Ctrl+S saves immediately.
    await user.keyboard('{Control>}s{/Control}');
    await waitFor(() => expect(requestsTo(fetchMock, 'PATCH /api/documents/d1')).toHaveLength(1));
    const [saved] = requestsTo(fetchMock, 'PATCH /api/documents/d1') as { version: number; content: { content: { type: string; attrs?: { level?: number } }[] } }[];
    expect(saved!.version).toBe(3);
    expect(saved!.content.content[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
    expect(await screen.findByText('All changes saved')).toBeTruthy();
  });

  it('shows a conflict banner when the document changed elsewhere', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents/d1': ok({ document: detail({ id: 'd1' }) }),
      'PATCH /api/documents/d1': () => ({
        status: 409,
        body: { error: { code: 'VERSION_CONFLICT', message: 'Changed elsewhere', details: { currentVersion: 9 } } },
      }),
    });
    renderApp('/documents/d1');
    const user = userEvent.setup();
    const content = await screen.findByLabelText('Document content');
    await user.click(content.querySelector('h1')!);
    await user.selectOptions(screen.getByLabelText('Text style'), 'paragraph');
    await user.keyboard('{Control>}s{/Control}');

    expect((await screen.findByRole('alert')).textContent).toContain('changed elsewhere');
    expect(screen.getByText('Not saved — newer version exists')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload document' })).toBeTruthy();
  });

  it('opens shared documents read-only for viewers', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: BOB }),
      'GET /api/documents/d1': ok({ document: detail({ id: 'd1', owner: ALICE, myRole: 'viewer' }) }),
    });
    renderApp('/documents/d1');

    expect(await screen.findByText('You have view-only access to this document.')).toBeTruthy();
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByLabelText('Document content').getAttribute('contenteditable')).toBe('false');
    expect((screen.getByLabelText('Document title') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText(/Owned by Alice Johnson/)).toBeTruthy();
  });

  it('shows a not-found state for missing or inaccessible documents', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }) });
    renderApp('/documents/missing');
    expect(await screen.findByRole('heading', { name: 'Document not found' })).toBeTruthy();
  });
});
