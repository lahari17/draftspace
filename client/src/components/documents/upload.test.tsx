import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DocumentDetail } from '../../api/types';
import { mockApi } from '../../test/mockApi';
import { renderApp } from '../../test/renderApp';
import { MAX_UPLOAD_BYTES, checkFile } from './UploadDialog';

const ALICE = { id: 'u1', email: 'alice@draftspace.test', name: 'Alice Johnson' };
const ok = (body: unknown) => () => ({ status: 200, body });

const imported: DocumentDetail = {
  id: 'imp1',
  title: 'Meeting notes',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  owner: ALICE,
  myRole: 'owner',
  version: 1,
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Imported text' }] }] },
};

const file = (name: string, content = 'hello', type = 'text/plain') => new File([content], name, { type });

async function openUploadDialog() {
  const user = userEvent.setup({ applyAccept: false });
  const [button] = await screen.findAllByRole('button', { name: 'Import file' });
  await user.click(button!);
  const dialog = screen.getByRole('dialog', { name: 'Import a document' });
  return { user, dialog, input: within(dialog).getByLabelText(/Choose file/) as HTMLInputElement };
}

describe('checkFile', () => {
  it('accepts supported extensions regardless of case', () => {
    expect(checkFile(file('a.txt'))).toBeUndefined();
    expect(checkFile(file('a.MD'))).toBeUndefined();
    expect(checkFile(file('Report.docx', 'PK'))).toBeUndefined();
  });

  it('rejects unsupported, empty and oversized files', () => {
    expect(checkFile(file('a.pdf'))).toMatch(/Unsupported file type/);
    expect(checkFile(file('README'))).toMatch(/Unsupported file type/);
    expect(checkFile(file('empty.txt', ''))).toBe('This file is empty.');
    expect(MAX_UPLOAD_BYTES).toBe(4 * 1024 * 1024); // must match the server limit
    expect(checkFile(new File([new Uint8Array(MAX_UPLOAD_BYTES)], 'max.txt'))).toBeUndefined();
    expect(checkFile(new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], 'big.txt'))).toBe(
      'This file is larger than the 4 MB upload limit.',
    );
  });
});

describe('upload dialog', () => {
  it('is offered on My Documents, in the header and the empty state', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents?scope=owned': ok({ documents: [] }) });
    renderApp('/');
    await screen.findByRole('heading', { name: 'No documents yet' });
    expect(screen.getAllByRole('button', { name: 'Import file' })).toHaveLength(2);
  });

  it('hides the import button on Shared with Me', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents?scope=shared': ok({ documents: [] }) });
    renderApp('/shared');
    await screen.findByRole('heading', { name: 'Nothing shared with you yet' });
    expect(screen.queryByRole('button', { name: 'Import file' })).toBeNull();
  });

  it('uploads the chosen file and opens the new document', async () => {
    let sent: FormData | undefined;
    mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': ok({ documents: [] }),
      'POST /api/documents/import': (body) => {
        sent = body as FormData;
        return { status: 201, body: { document: imported, notes: [] } };
      },
      'GET /api/documents/imp1': ok({ document: imported }),
    });
    const router = renderApp('/');
    const { user, dialog, input } = await openUploadDialog();

    const importButton = within(dialog).getByRole('button', { name: 'Import' }) as HTMLButtonElement;
    expect(importButton.disabled).toBe(true);
    await user.upload(input, file('Meeting notes.md', '# Hi', 'text/markdown'));
    expect(within(dialog).getByText('Meeting notes.md')).toBeTruthy();
    await user.click(importButton);

    await waitFor(() => expect(router.state.location.pathname).toBe('/documents/imp1'));
    expect((sent!.get('file') as File).name).toBe('Meeting notes.md');
    expect(sent!.get('title')).toBe('Meeting notes');
    expect(await screen.findByText('Imported “Meeting notes”')).toBeTruthy();
    expect(((await screen.findByLabelText('Document title')) as HTMLInputElement).value).toBe('Meeting notes');
  });

  it('reports conversion notes after importing', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': ok({ documents: [] }),
      'POST /api/documents/import': () => ({
        status: 201,
        body: { document: imported, notes: ['Images were not imported.'] },
      }),
      'GET /api/documents/imp1': ok({ document: imported }),
    });
    renderApp('/');
    const { user, dialog, input } = await openUploadDialog();
    await user.upload(input, file('notes.docx', 'PK', 'application/octet-stream'));
    await user.click(within(dialog).getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Imported “Meeting notes”. Images were not imported.')).toBeTruthy();
  });

  it('blocks unsupported files before uploading', async () => {
    const fetchMock = mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': ok({ documents: [] }),
    });
    renderApp('/');
    const { user, dialog, input } = await openUploadDialog();
    await user.upload(input, file('scan.pdf', '%PDF', 'application/pdf'));

    expect(within(dialog).getByRole('alert').textContent).toMatch(/Unsupported file type/);
    expect((within(dialog).getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/import'))).toBe(false);
  });

  it('shows the server error and stays open when the import is rejected', async () => {
    mockApi({
      'GET /api/auth/me': ok({ user: ALICE }),
      'GET /api/documents?scope=owned': ok({ documents: [] }),
      'POST /api/documents/import': () => ({
        status: 422,
        body: { error: { code: 'INVALID_FILE', message: 'This file is not a valid Word document.' } },
      }),
    });
    const router = renderApp('/');
    const { user, dialog, input } = await openUploadDialog();
    await user.upload(input, file('fake.docx', 'not a zip'));
    await user.click(within(dialog).getByRole('button', { name: 'Import' }));

    expect((await within(dialog).findByRole('alert')).textContent).toBe('This file is not a valid Word document.');
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole('dialog', { name: 'Import a document' })).toBeTruthy();
  });
});
