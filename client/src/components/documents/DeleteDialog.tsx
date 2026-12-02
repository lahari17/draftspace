import { useDeleteDocument } from '../../api/documents';
import type { DocumentSummary } from '../../api/types';
import { Button } from '../Button';
import { Dialog } from '../Dialog';
import { useToast } from '../Toast';

export function DeleteDialog({ document, onClose }: { document: DocumentSummary | null; onClose: () => void }) {
  const remove = useDeleteDocument();
  const toast = useToast();

  const handleDelete = () => {
    if (!document) return;
    remove.mutate(document.id, {
      onSuccess: () => {
        toast.success(`“${document.title}” was deleted`);
        onClose();
      },
      onError: (err) => toast.error(err.message || 'Could not delete the document'),
    });
  };

  return (
    <Dialog
      open={document !== null}
      onClose={onClose}
      title="Delete document?"
      description={
        <>
          <strong className="font-medium text-slate-900">“{document?.title}”</strong> will be permanently deleted,
          including for anyone it is shared with. This cannot be undone.
        </>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete} loading={remove.isPending}>
            Delete
          </Button>
        </>
      }
    >
      {null}
    </Dialog>
  );
}
