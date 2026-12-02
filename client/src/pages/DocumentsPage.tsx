import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCreateDocument, useDocuments } from '../api/documents';
import type { DocumentScope, DocumentSummary } from '../api/types';
import { Button } from '../components/Button';
import { DeleteDialog } from '../components/documents/DeleteDialog';
import { DocumentList, DocumentListSkeleton } from '../components/documents/DocumentList';
import { RenameDialog } from '../components/documents/RenameDialog';
import { LeaveDialog } from '../components/sharing/LeaveDialog';
import { ShareDialog } from '../components/sharing/ShareDialog';
import { ErrorState } from '../components/ErrorState';
import { UploadDialog } from '../components/documents/UploadDialog';
import { FileTextIcon, PlusIcon, SearchIcon, UploadIcon } from '../components/Icons';
import { useToast } from '../components/Toast';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const COPY = {
  owned: {
    title: 'My Documents',
    emptyTitle: 'No documents yet',
    emptyBody: 'Create your first document, or import a .txt, .md or .docx file.',
  },
  shared: {
    title: 'Shared with Me',
    emptyTitle: 'Nothing shared with you yet',
    emptyBody: 'When someone shares a document with you, it will appear here.',
  },
} as const;

export function DocumentsPage({ scope }: { scope: DocumentScope }) {
  const copy = COPY[scope];
  useDocumentTitle(copy.title);

  const documents = useDocuments(scope);
  const create = useCreateDocument();
  const navigate = useNavigate();
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = useState<DocumentSummary | null>(null);
  const [sharing, setSharing] = useState<DocumentSummary | null>(null);
  const [leaving, setLeaving] = useState<DocumentSummary | null>(null);
  const [uploading, setUploading] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? (documents.data ?? []).filter((d) => d.title.toLowerCase().includes(q)) : (documents.data ?? []);
  }, [documents.data, query]);

  const handleCreate = () => {
    create.mutate(undefined, {
      onSuccess: (doc) => void navigate(`/documents/${doc.id}`),
      onError: (err) => toast.error(err.message || 'Could not create a document'),
    });
  };

  const newButton = scope === 'owned' && (
    <div className="flex gap-2">
      <Button variant="secondary" onClick={() => setUploading(true)}>
        <UploadIcon />
        Import file
      </Button>
      <Button onClick={handleCreate} loading={create.isPending}>
        {!create.isPending && <PlusIcon />}
        New document
      </Button>
    </div>
  );

  const count = documents.data?.length ?? 0;

  return (
    <section aria-labelledby="page-title">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="page-title" className="text-2xl font-semibold tracking-tight text-slate-900">
            {copy.title}
          </h1>
          {documents.isSuccess && count > 0 && (
            <p className="mt-1 text-sm text-slate-500">
              {count} {count === 1 ? 'document' : 'documents'}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {count > 0 && (
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by title"
                aria-label="Search documents by title"
                className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm shadow-sm placeholder:text-slate-400 focus:outline-2 focus:outline-offset-0 focus:outline-blue-600 sm:w-64"
              />
            </div>
          )}
          {newButton}
        </div>
      </div>

      {documents.isPending ? (
        <DocumentListSkeleton />
      ) : documents.isError ? (
        <ErrorState message="We couldn't load your documents." onRetry={() => void documents.refetch()} />
      ) : count === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600">
            <FileTextIcon className="h-6 w-6" />
          </span>
          <h2 className="text-base font-semibold text-slate-900">{copy.emptyTitle}</h2>
          <p className="mt-1 mb-6 max-w-sm text-sm text-slate-600">{copy.emptyBody}</p>
          {newButton}
        </div>
      ) : filtered.length === 0 ? (
        <p role="status" className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No documents match “{query.trim()}”.
        </p>
      ) : (
        <DocumentList
          documents={filtered}
          onRename={setRenaming}
          onDelete={setDeleting}
          onShare={setSharing}
          onLeave={setLeaving}
        />
      )}

      <RenameDialog document={renaming} onClose={() => setRenaming(null)} />
      <DeleteDialog document={deleting} onClose={() => setDeleting(null)} />
      <ShareDialog document={sharing} onClose={() => setSharing(null)} />
      <LeaveDialog document={leaving} onClose={() => setLeaving(null)} />
      {scope === 'owned' && <UploadDialog open={uploading} onClose={() => setUploading(false)} />}
    </section>
  );
}
