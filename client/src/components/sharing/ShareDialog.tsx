import { useEffect, useState, type FormEvent } from 'react';
import { isApiError } from '../../api/client';
import { useRemoveShare, useShareDocument, useShares } from '../../api/sharing';
import type { Share, ShareRole, User } from '../../api/types';
import { Avatar } from '../Avatar';
import { Button } from '../Button';
import { Dialog } from '../Dialog';
import { ErrorState } from '../ErrorState';
import { XIcon } from '../Icons';
import { Spinner } from '../Spinner';
import { TextField } from '../TextField';
import { useToast } from '../Toast';

export interface ShareTarget {
  id: string;
  title: string;
  owner: User;
}

const ROLE_LABEL: Record<ShareRole, string> = { viewer: 'Viewer', editor: 'Editor' };

const selectClass =
  'h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-800 shadow-sm focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50';

/** Owner-only dialog: add people by email, change their role, or remove their access. */
export function ShareDialog({ document, onClose }: { document: ShareTarget | null; onClose: () => void }) {
  return (
    <Dialog
      open={document !== null}
      onClose={onClose}
      size="lg"
      title={document ? `Share “${document.title}”` : 'Share'}
      description="Viewers can read the document. Editors can also edit and rename it. Only you can share or delete it."
      footer={<Button onClick={onClose}>Done</Button>}
    >
      {document && <ShareDialogBody document={document} />}
    </Dialog>
  );
}

function ShareDialogBody({ document }: { document: ShareTarget }) {
  const shares = useShares(document.id, true);
  const share = useShareDocument(document.id);
  const toast = useToast();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareRole>('viewer');
  const [error, setError] = useState<string>();

  useEffect(() => setError(undefined), [email]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return setError('Enter an email address');
    if (!/^\S+@\S+\.\S+$/.test(trimmed)) return setError('Enter a valid email address');

    const existing = shares.data?.find((s) => s.user.email === trimmed.toLowerCase());
    share.mutate(
      { email: trimmed, role },
      {
        onSuccess: (result) => {
          setEmail('');
          toast.success(
            existing
              ? `${result.user.name} is now ${role === 'editor' ? 'an editor' : 'a viewer'}`
              : `Shared with ${result.user.name} as ${role === 'editor' ? 'an editor' : 'a viewer'}`,
          );
        },
        onError: (err) =>
          setError(isApiError(err) ? (err.fieldErrors().email ?? err.message) : 'Could not share the document'),
      },
    );
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <TextField
          label="Add people by email"
          type="email"
          placeholder="name@company.com"
          autoComplete="off"
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error}
          className="flex-1"
        />
        <div className="flex gap-2 sm:pt-6">
          <label className="sr-only" htmlFor="share-role">
            Access level
          </label>
          <select id="share-role" value={role} onChange={(e) => setRole(e.target.value as ShareRole)} className={selectClass}>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
          </select>
          <Button type="submit" loading={share.isPending} className="h-9">
            Share
          </Button>
        </div>
      </form>

      <section aria-labelledby="people-heading">
        <h3 id="people-heading" className="mb-2 text-sm font-medium text-slate-900">
          People with access
        </h3>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          <li className="flex items-center gap-3 px-3 py-2.5">
            <Avatar name={document.owner.name} seed={document.owner.id} />
            <PersonLabel user={document.owner} />
            <span className="px-2 text-sm text-slate-500">Owner</span>
          </li>
          {shares.data?.map((s) => <CollaboratorRow key={s.user.id} documentId={document.id} share={s} />)}
        </ul>
        {shares.isPending && (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-500">
            <Spinner className="h-4 w-4" /> Loading people…
          </p>
        )}
        {shares.isError && (
          <div className="mt-3">
            <ErrorState message="Couldn't load who has access." onRetry={() => void shares.refetch()} />
          </div>
        )}
        {shares.isSuccess && shares.data.length === 0 && (
          <p className="mt-3 text-sm text-slate-500">Only you have access to this document.</p>
        )}
      </section>
    </div>
  );
}

function PersonLabel({ user }: { user: User }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
      <p className="truncate text-xs text-slate-500">{user.email}</p>
    </div>
  );
}

function CollaboratorRow({ documentId, share }: { documentId: string; share: Share }) {
  const update = useShareDocument(documentId);
  const remove = useRemoveShare(documentId);
  const toast = useToast();
  const busy = update.isPending || remove.isPending;

  const changeRole = (role: ShareRole) =>
    update.mutate(
      { email: share.user.email, role },
      {
        onSuccess: () => toast.success(`${share.user.name} is now ${role === 'editor' ? 'an editor' : 'a viewer'}`),
        onError: (err) => toast.error(err.message || 'Could not change access'),
      },
    );

  const revoke = () =>
    remove.mutate(share.user.id, {
      onSuccess: () => toast.success(`Removed ${share.user.name}'s access`),
      onError: (err) => toast.error(err.message || 'Could not remove access'),
    });

  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Avatar name={share.user.name} seed={share.user.id} />
      <PersonLabel user={share.user} />
      <label className="sr-only" htmlFor={`role-${share.user.id}`}>
        Access level for {share.user.name}
      </label>
      <select
        id={`role-${share.user.id}`}
        value={share.role}
        disabled={busy}
        onChange={(e) => changeRole(e.target.value as ShareRole)}
        className={selectClass}
      >
        {(['viewer', 'editor'] as const).map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={revoke}
        disabled={busy}
        aria-label={`Remove access for ${share.user.name}`}
        title="Remove access"
        className="rounded-md p-2 text-slate-500 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50"
      >
        {remove.isPending ? <Spinner className="h-4 w-4" /> : <XIcon />}
      </button>
    </li>
  );
}
