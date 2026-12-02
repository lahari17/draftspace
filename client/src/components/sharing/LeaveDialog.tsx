import { useRemoveShare } from '../../api/sharing';
import type { DocumentSummary } from '../../api/types';
import { useCurrentUser } from '../../auth/useAuth';
import { Button } from '../Button';
import { Dialog } from '../Dialog';
import { useToast } from '../Toast';

/** Confirms removing yourself from a document someone else shared with you. */
export function LeaveDialog({ document, onClose }: { document: DocumentSummary | null; onClose: () => void }) {
  const { data: me } = useCurrentUser();
  const leave = useRemoveShare(document?.id ?? '');
  const toast = useToast();

  const handleLeave = () => {
    if (!document || !me) return;
    leave.mutate(me.id, {
      onSuccess: () => {
        toast.success(`You left “${document.title}”`);
        onClose();
      },
      onError: (err) => toast.error(err.message || 'Could not leave the document'),
    });
  };

  return (
    <Dialog
      open={document !== null}
      onClose={onClose}
      title="Leave shared document?"
      description={
        <>
          You will lose access to <strong className="font-medium text-slate-900">“{document?.title}”</strong>.{' '}
          {document?.owner.name} can share it with you again.
        </>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleLeave} loading={leave.isPending}>
            Leave
          </Button>
        </>
      }
    >
      {null}
    </Dialog>
  );
}
