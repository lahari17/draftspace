import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { DocumentSummary } from '../../api/types';
import { formatDateTime, formatRelativeTime } from '../../lib/time';
import { FileTextIcon, LogOutIcon, PencilIcon, TrashIcon, UserPlusIcon, UsersIcon } from '../Icons';
import { RoleBadge } from '../RoleBadge';

interface DocumentListProps {
  documents: DocumentSummary[];
  onRename: (doc: DocumentSummary) => void;
  onDelete: (doc: DocumentSummary) => void;
  onShare: (doc: DocumentSummary) => void;
  onLeave: (doc: DocumentSummary) => void;
}

const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[minmax(0,1fr)_12rem_9rem_7.5rem]';

function RowAction({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label.split(' “')[0]}
      className={`row-action rounded-md p-2 text-slate-500 focus-visible:outline-2 focus-visible:outline-blue-600 ${
        danger ? 'hover:bg-red-50 hover:text-red-700' : 'hover:bg-slate-200 hover:text-slate-900'
      }`}
    >
      {children}
    </button>
  );
}

function SharingInfo({ doc }: { doc: DocumentSummary }) {
  if (doc.myRole === 'owner') {
    return doc.shareCount > 0 ? (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="Shared with other people">
        <UsersIcon className="h-3.5 w-3.5" />
        Shared with {doc.shareCount}
      </span>
    ) : null;
  }
  return <RoleBadge role={doc.myRole} />;
}

export function DocumentList({ documents, onRename, onDelete, onShare, onLeave }: DocumentListProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div
        aria-hidden="true"
        className={`${COLUMNS} border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium uppercase tracking-wide text-slate-500`}
      >
        <span>Name</span>
        <span className="hidden md:block">Owner</span>
        <span className="hidden md:block">Last edited</span>
        <span />
      </div>
      <ul className="divide-y divide-slate-100">
        {documents.map((doc) => {
          const owned = doc.myRole === 'owner';
          return (
            <li key={doc.id} className={`${COLUMNS} group relative px-4 py-3 hover:bg-slate-50 focus-within:bg-slate-50`}>
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  <FileTextIcon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  {/* The title link covers the whole row (::after overlay) for a large click target. */}
                  <Link
                    to={`/documents/${doc.id}`}
                    className="block truncate font-medium text-slate-900 after:absolute after:inset-0 focus-visible:outline-none group-focus-within:underline"
                  >
                    {doc.title}
                  </Link>
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 md:hidden">
                    <span title={formatDateTime(doc.updatedAt)}>Edited {formatRelativeTime(doc.updatedAt)}</span>
                    {!owned && <span>· {doc.owner.name}</span>}
                    <SharingInfo doc={doc} />
                  </p>
                  {owned && doc.shareCount > 0 && (
                    <p className="hidden md:block">
                      <SharingInfo doc={doc} />
                    </p>
                  )}
                </div>
              </div>

              <div className="hidden min-w-0 items-center gap-2 text-sm text-slate-600 md:flex">
                <span className="truncate">{owned ? 'Me' : doc.owner.name}</span>
                {!owned && <RoleBadge role={doc.myRole} />}
              </div>

              <time dateTime={doc.updatedAt} title={formatDateTime(doc.updatedAt)} className="hidden text-sm text-slate-600 md:block">
                {formatRelativeTime(doc.updatedAt)}
              </time>

              <div className="relative z-10 flex justify-end gap-0.5">
                {owned && (
                  <RowAction label={`Share “${doc.title}”`} onClick={() => onShare(doc)}>
                    <UserPlusIcon />
                  </RowAction>
                )}
                {doc.myRole !== 'viewer' && (
                  <RowAction label={`Rename “${doc.title}”`} onClick={() => onRename(doc)}>
                    <PencilIcon />
                  </RowAction>
                )}
                {owned ? (
                  <RowAction label={`Delete “${doc.title}”`} onClick={() => onDelete(doc)} danger>
                    <TrashIcon />
                  </RowAction>
                ) : (
                  <RowAction label={`Leave “${doc.title}”`} onClick={() => onLeave(doc)} danger>
                    <LogOutIcon />
                  </RowAction>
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
          <div className="h-9 w-9 animate-pulse motion-reduce:animate-none rounded-lg bg-slate-200" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 animate-pulse motion-reduce:animate-none rounded bg-slate-200" />
            <div className="h-3 w-1/5 animate-pulse motion-reduce:animate-none rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
