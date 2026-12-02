import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { isApiError, isDocumentAccessError } from '../api/client';
import type { DocumentDetail } from '../api/types';
import { Button } from '../components/Button';
import { AlertIcon, ArrowLeftIcon, EyeIcon, UserPlusIcon } from '../components/Icons';
import { RoleBadge } from '../components/RoleBadge';
import { ShareDialog } from '../components/sharing/ShareDialog';
import { MAIN_CONTENT_ID, SkipLink } from '../components/SkipLink';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { createEditorExtensions } from './extensions';
import { SaveStatus } from './SaveStatus';
import { TitleInput } from './TitleInput';
import { Toolbar } from './Toolbar';
import { useAutosave } from './useAutosave';

interface DocumentEditorProps {
  document: DocumentDetail;
  /** Discards local state and loads the latest saved version from the server. */
  onReload: () => void;
}

export function DocumentEditor({ document, onReload }: DocumentEditorProps) {
  const readOnly = document.myRole === 'viewer';
  const [title, setTitle] = useState(document.title);
  useDocumentTitle(title);

  const autosave = useAutosave(document.id, document.version);
  const controllerRef = useRef(autosave.controller);
  controllerRef.current = autosave.controller;
  const [shareOpen, setShareOpen] = useState(false);
  // A save rejected as FORBIDDEN/NOT_FOUND means access was revoked or downgraded while the document
  // was open. Any other failure (network, server error, rejected request) is a retryable save error.
  const accessLost = autosave.status === 'error' && isDocumentAccessError(autosave.error);
  const saveErrorMessage =
    autosave.status === 'error' && !accessLost && isApiError(autosave.error) ? autosave.error.message : undefined;

  const editor = useEditor({
    extensions: createEditorExtensions(),
    content: document.content,
    editable: !readOnly,
    // Base styles live in index.css; an injected <style> tag would violate the CSP (no inline styles).
    injectCSS: false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class:
          'prose prose-slate max-w-none min-h-[60vh] focus:outline-none prose-headings:font-semibold prose-headings:tracking-tight prose-p:my-2 prose-li:my-0.5',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Document content',
        'aria-readonly': String(readOnly),
      },
    },
    onUpdate: ({ editor: e }) => controllerRef.current.change(e.getJSON()),
  });

  const words = useEditorState({ editor, selector: ({ editor: e }) => e.storage.characterCount.words() as number });

  // Put the cursor in the body of a brand-new, empty document.
  useEffect(() => {
    if (!readOnly && editor.isEmpty) editor.commands.focus('start');
  }, [editor, readOnly]);

  const backTo = document.myRole === 'owner' ? '/' : '/shared';

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <SkipLink onActivate={readOnly ? undefined : () => editor.commands.focus()}>Skip to document</SkipLink>
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="flex items-center gap-2 px-3 py-2 sm:px-4">
          <Link
            to={backTo}
            aria-label="Back to documents"
            title="Back to documents"
            className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <ArrowLeftIcon className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <TitleInput documentId={document.id} title={title} readOnly={readOnly} onRenamed={setTitle} />
            {document.myRole !== 'owner' && (
              <p className="flex items-center gap-2 px-2 text-xs text-slate-500">
                Owned by {document.owner.name} <RoleBadge role={document.myRole} />
              </p>
            )}
          </div>
          {!readOnly && (
            <SaveStatus
              status={autosave.status}
              lastSavedAt={autosave.lastSavedAt}
              errorMessage={saveErrorMessage}
              onRetry={() => void autosave.controller.flush()}
            />
          )}
          {document.myRole === 'owner' && (
            <Button onClick={() => setShareOpen(true)} className="ml-2">
              <UserPlusIcon />
              <span className="sr-only sm:not-sr-only">Share</span>
            </Button>
          )}
        </div>
        {!readOnly && (
          <div className="border-t border-slate-100 px-3 py-1.5 sm:px-4">
            <div className="mx-auto max-w-[816px]">
              <Toolbar editor={editor} />
            </div>
          </div>
        )}
      </header>

      {readOnly && (
        <div role="note" className="flex items-center justify-center gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <EyeIcon className="h-4 w-4" />
          You have view-only access to this document.
        </div>
      )}

      {accessLost && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 bg-red-50 px-4 py-3 text-sm text-red-900">
          <AlertIcon className="h-4 w-4" />
          <span>Your edit access to this document was removed, so your latest changes could not be saved.</span>
          <Button variant="secondary" onClick={onReload}>
            Reload document
          </Button>
        </div>
      )}

      {autosave.status === 'conflict' && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-3 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertIcon className="h-4 w-4" />
          <span>
            This document was changed elsewhere, so your latest edits could not be saved. Reload to see the current
            version.
          </span>
          <Button variant="secondary" onClick={onReload}>
            Reload document
          </Button>
        </div>
      )}

      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex-1 px-2 py-6 focus:outline-none sm:px-6 sm:py-10">
        <article
          className="mx-auto max-w-[816px] cursor-text rounded-sm bg-white px-6 py-10 shadow-sm ring-1 ring-slate-200 sm:px-16 sm:py-14"
          onClick={(e) => {
            // Clicking the empty page area below the text focuses the end of the document.
            if (e.target === e.currentTarget && !readOnly) editor.commands.focus('end');
          }}
        >
          <EditorContent editor={editor} />
        </article>
      </main>

      <footer className="sticky bottom-0 border-t border-slate-200 bg-white/90 px-4 py-1.5 text-xs text-slate-500 backdrop-blur">
        {words} {words === 1 ? 'word' : 'words'}
      </footer>

      {document.myRole === 'owner' && (
        <ShareDialog
          document={shareOpen ? { id: document.id, title, owner: document.owner } : null}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
