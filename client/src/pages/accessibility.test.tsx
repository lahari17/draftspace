import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DocumentDetail } from '../api/types';
import { mockApi } from '../test/mockApi';
import { renderApp } from '../test/renderApp';

const ALICE = { id: 'u1', email: 'alice@draftspace.test', name: 'Alice Johnson' };
const ok = (body: unknown) => () => ({ status: 200, body });

const doc: DocumentDetail = {
  id: 'd1',
  title: 'Plan',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  owner: ALICE,
  myRole: 'owner',
  version: 1,
  content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] },
};

describe('skip links', () => {
  it('is the first Tab stop on the dashboard and moves focus to the main content', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents?scope=owned': ok({ documents: [] }) });
    renderApp('/');
    await screen.findByRole('heading', { name: 'No documents yet' });
    const user = userEvent.setup();

    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(document.activeElement).toBe(skip);
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('jumps straight into the document body in the editor', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents/d1': ok({ document: doc }) });
    renderApp('/documents/d1');
    const content = await screen.findByRole('textbox', { name: 'Document content' });
    const user = userEvent.setup();

    (document.activeElement as HTMLElement | null)?.blur();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Skip to document' }));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(content.contains(document.activeElement)).toBe(true));
  });
});

describe('editor accessibility', () => {
  it('exposes the document body as a labelled multi-line text box', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents/d1': ok({ document: doc }) });
    renderApp('/documents/d1');
    const content = await screen.findByRole('textbox', { name: 'Document content' });
    expect(content.getAttribute('aria-multiline')).toBe('true');
    expect(content.getAttribute('contenteditable')).toBe('true');
  });

  it('does not inject inline <style> tags (required by the Content-Security-Policy)', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents/d1': ok({ document: doc }) });
    renderApp('/documents/d1');
    await screen.findByRole('textbox', { name: 'Document content' });
    expect(document.querySelectorAll('style[data-tiptap-style]')).toHaveLength(0);
  });

  it('makes the toolbar a single Tab stop navigated with arrow keys', async () => {
    mockApi({ 'GET /api/auth/me': ok({ user: ALICE }), 'GET /api/documents/d1': ok({ document: doc }) });
    renderApp('/documents/d1');
    const toolbar = await screen.findByRole('toolbar', { name: 'Formatting' });
    const user = userEvent.setup();

    const tabStops = () =>
      Array.from(toolbar.querySelectorAll<HTMLElement>('button, select')).filter((el) => el.tabIndex === 0);
    // Undo/Redo are disabled in a freshly opened document, so the Text style select is the Tab stop.
    const style = within(toolbar).getByLabelText('Text style');
    expect(tabStops()).toEqual([style]);

    style.focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(within(toolbar).getByRole('button', { name: 'Bold' }));
    expect((style as HTMLSelectElement).value).toBe('paragraph'); // arrows navigate, they don't change the value
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(within(toolbar).getByRole('button', { name: 'Italic' }));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(within(toolbar).getByRole('button', { name: 'Numbered list' }));
    await user.keyboard('{ArrowRight}'); // wraps around
    expect(document.activeElement).toBe(style);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(within(toolbar).getByRole('button', { name: 'Numbered list' }));

    // The last focused control becomes the toolbar's only Tab stop.
    expect(tabStops()).toEqual([within(toolbar).getByRole('button', { name: 'Numbered list' })]);
  });
});
