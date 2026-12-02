import { useEffect, useId, useState, type DragEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useImportDocument } from '../../api/documents';
import { isApiError } from '../../api/client';
import { Button } from '../Button';
import { Dialog } from '../Dialog';
import { FileTextIcon, UploadIcon } from '../Icons';
import { useToast } from '../Toast';

export const ACCEPTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'] as const;
/** Matches the server limit (4 MB, below Vercel's 4.5 MB request body limit). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_UPLOAD_LABEL = `${MAX_UPLOAD_BYTES / (1024 * 1024)} MB`;

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Quick client-side checks for a friendly message; the server re-validates everything. */
export function checkFile(file: File): string | undefined {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (!file.name.includes('.') || !(ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) {
    return 'Unsupported file type. Choose a .txt, .md or .docx file.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return `This file is larger than the ${MAX_UPLOAD_LABEL} upload limit.`;
  return undefined;
}

export function UploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const importDocument = useImportDocument();
  const navigate = useNavigate();
  const toast = useToast();
  const inputId = useId();
  const errorId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string>();
  const [dragging, setDragging] = useState(false);

  const { reset } = importDocument;
  useEffect(() => {
    if (open) {
      setFile(null);
      setError(undefined);
      setDragging(false);
      reset();
    }
  }, [open, reset]);

  const choose = (selected: File | undefined) => {
    if (!selected) return;
    setFile(selected);
    setError(checkFile(selected));
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length > 1) {
      setFile(null);
      return setError('Drop one file at a time.');
    }
    choose(event.dataTransfer.files[0]);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!file) return setError('Choose a file to import.');
    const problem = checkFile(file);
    if (problem) return setError(problem);
    importDocument.mutate(file, {
      onSuccess: ({ document, notes }) => {
        toast.success(
          notes.length ? `Imported “${document.title}”. ${notes.join(' ')}` : `Imported “${document.title}”`,
        );
        onClose();
        void navigate(`/documents/${document.id}`);
      },
      onError: (err) => setError(isApiError(err) ? err.message : 'Import failed. Please try again.'),
    });
  };

  const close = () => {
    if (!importDocument.isPending) onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Import a document"
      description="Create a new document from a text, Markdown or Word file."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={importDocument.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="upload-form" loading={importDocument.isPending} disabled={!file || !!error}>
            Import
          </Button>
        </>
      }
    >
      <form id="upload-form" onSubmit={handleSubmit} noValidate>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors ${
            dragging ? 'border-blue-500 bg-blue-50' : error ? 'border-red-300 bg-red-50/40' : 'border-slate-300 bg-slate-50'
          }`}
        >
          {file && !error ? (
            <>
              <FileTextIcon className="mb-2 h-8 w-8 text-blue-600" />
              <p className="max-w-full truncate text-sm font-medium text-slate-900">{file.name}</p>
              <p className="mt-0.5 text-xs text-slate-500">{formatSize(file.size)}</p>
            </>
          ) : (
            <>
              <UploadIcon className="mb-2 h-8 w-8 text-slate-400" />
              <p className="text-sm text-slate-700">Drag and drop a file here, or</p>
            </>
          )}
          <label
            htmlFor={inputId}
            className="mt-3 cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600"
          >
            {file ? 'Choose a different file' : 'Choose file'}
            <input
              id={inputId}
              type="file"
              accept={[...ACCEPTED_EXTENSIONS, 'text/plain', 'text/markdown', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].join(',')}
              className="sr-only"
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = ''; // allow re-selecting the same file after an error
              }}
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">Supported: .txt, .md, .docx · Max {MAX_UPLOAD_LABEL}</p>
        {error && (
          <p id={errorId} role="alert" className="mt-2 text-sm text-red-700">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
