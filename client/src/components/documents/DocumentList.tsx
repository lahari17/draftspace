import { Link } from 'react-router';
import type { DocumentSummary } from '../../api/types';
import { useCurrentUser } from '../../auth/useAuth';
import { formatDateTime, formatRelativeTime } from '../../lib/time';
import { FileTextIcon, PencilIcon, TrashIcon } from '../Icons';
import { RoleBadge } from '../RoleBadge';

interface DocumentListProps {
  documents: DocumentSummary[];
  onRename: (doc: DocumentSummary) => void;
  onDelete: (doc: DocumentSummary) => void;
}

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[minmax(0,1fr)_11rem_9rem_5rem]';

export function DocumentList({ documents, onRename, onDelete }: DocumentListProps) {
  const { data: me } = useCurrentUser();

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div
        aria-hidden="true"
        className={`${COLUMNS} border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium uppercase tracking-wide text-slate-500`}
      >
        <span>Name</span>
        <span className="hidden md:block">Owner</span>
        <span className="hidden md:block">Last edited</span>
        <span className="sr-only md:not-sr-only" />
      </div>
      <ul className="divide-y divide-slate-100">
        {documents.map((doc) => {
          const ownedByMe = doc.owner.id === me?.id;
          return (
            <li key={doc.id} className={`${COLUMNS} group relative px-4 py-3 hover:bg-slate-50 focus-within:bg-slate-50`}>
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <FileTextIcon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  {/* The title link covers the whole row (see the ::after overlay) for a large click target. */}
                  <Link
                    to={`/documents/${doc.id}`}
                    className="block truncate font-medium text-slate-900 after:absolute after:inset-0 focus-visible:outline-none group-focus-within:underline"
                  >
                    {doc.title}
                  </Link>
                  <p className="flex items-center gap-2 text-xs text-slate-500 md:hidden">
                    <span title={formatDateTime(doc.updatedAt)}>Edited {formatRelativeTime(doc.updatedAt)}</span>
                    {!ownedByMe && <RoleBadge role={doc.myRole} />}
                  </p>
                </div>
              </div>

              <div className="hidden min-w-0 items-center gap-2 text-sm text-slate-600 md:flex">
                <span className="truncate">{ownedByMe ? 'Me' : doc.owner.name}</span>
                {!ownedByMe && <RoleBadge role={doc.myRole} />}
              </div>

              <time
                dateTime={doc.updatedAt}
                title={formatDateTime(doc.updatedAt)}
                className="hidden text-sm text-slate-600 md:block"
              >
                {formatRelativeTime(doc.updatedAt)}
              </time>

              <div className="relative z-10 flex justify-end gap-1">
                {doc.myRole !== 'viewer' && (
                  <button
                    type="button"
                    onClick={() => onRename(doc)}
                    aria-label={`Rename “${doc.title}”`}
                    title="Rename"
                    className="rounded-md p-2 text-slate-500 opacity-100 hover:bg-slate-200 hover:text-slate-900 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-blue-600 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                  >
                    <PencilIcon />
                  </button>
                )}
                {doc.myRole === 'owner' && (
                  <button
                    type="button"
                    onClick={() => onDelete(doc)}
                    aria-label={`Delete “${doc.title}”`}
                    title="Delete"
                    className="rounded-md p-2 text-slate-500 opacity-100 hover:bg-red-50 hover:text-red-700 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-blue-600 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                  >
                    <TrashIcon />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DocumentListSkeleton() {
  return (
    <div role="status" aria-label="Loading documents" className="rounded-xl border border-slate-200 bg-white shadow-sm">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-0">
          <div className="h-9 w-9 animate-pulse rounded-lg bg-slate-200" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 animate-pulse rounded bg-slate-200" />
            <div className="h-3 w-1/5 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
