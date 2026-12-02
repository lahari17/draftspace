import { useEffect, useState, type FormEvent } from 'react';
import { useRenameDocument } from '../../api/documents';
import { isApiError } from '../../api/client';
import type { DocumentSummary } from '../../api/types';
import { Button } from '../Button';
import { Dialog } from '../Dialog';
import { TextField } from '../TextField';
import { useToast } from '../Toast';

const MAX_TITLE = 200;

export function RenameDialog({ document, onClose }: { document: DocumentSummary | null; onClose: () => void }) {
  const rename = useRenameDocument();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string>();

  const { reset } = rename;
  // Reset the form whenever a (different) document is opened for renaming.
  useEffect(() => {
    if (document) {
      setTitle(document.title);
      setError(undefined);
      reset();
    }
  }, [document, reset]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!document) return;
    const trimmed = title.trim();
    if (!trimmed) return setError('Title cannot be empty');
    if (trimmed === document.title) return onClose();
    rename.mutate(
      { id: document.id, title: trimmed },
      {
        onSuccess: () => {
          toast.success('Document renamed');
          onClose();
        },
        onError: (err) => setError(isApiError(err) ? (err.fieldErrors().title ?? err.message) : 'Rename failed'),
      },
    );
  };

  return (
    <Dialog
      open={document !== null}
      onClose={onClose}
      title="Rename document"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rename-form" loading={rename.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="rename-form" onSubmit={handleSubmit} noValidate>
        <TextField
          label="Title"
          value={title}
          maxLength={MAX_TITLE}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setTitle(e.target.value);
            setError(undefined);
          }}
          error={error}
        />
      </form>
    </Dialog>
  );
}
