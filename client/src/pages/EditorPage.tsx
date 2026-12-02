import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { useDocument } from '../api/documents';
import { ErrorState } from '../components/ErrorState';
import { FileTextIcon } from '../components/Icons';
import { FullPageSpinner } from '../components/Spinner';
import { DocumentEditor } from '../editor/DocumentEditor';

export function EditorPage() {
  const { id = '' } = useParams();
  const document = useDocument(id);
  // Incremented to remount the editor with freshly loaded content (after a save conflict).
  const [loadKey, setLoadKey] = useState(0);

  if (document.isPending || (document.isFetching && !document.data)) {
    return <FullPageSpinner label="Opening document…" />;
  }

  if (document.isError) {
    if (isApiError(document.error, 404)) {
      return (
        <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <FileTextIcon className="h-6 w-6" />
          </span>
          <h1 className="text-xl font-semibold text-slate-900">Document not found</h1>
          <p className="max-w-sm text-sm text-slate-600">
            It may have been deleted, or you may not have access to it.
          </p>
          <Link to="/" className="text-sm font-medium text-blue-700 hover:underline">
            Back to your documents
          </Link>
        </main>
      );
    }
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <ErrorState message="We couldn't open this document." onRetry={() => void document.refetch()} />
      </div>
    );
  }

  return (
    <DocumentEditor
      key={`${document.data.id}:${loadKey}`}
      document={document.data}
      onReload={() => {
        void document.refetch().then(() => setLoadKey((k) => k + 1));
      }}
    />
  );
}
