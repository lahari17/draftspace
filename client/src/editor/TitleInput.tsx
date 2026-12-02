import { useEffect, useRef, useState } from 'react';
import { isApiError } from '../api/client';
import { useRenameDocument } from '../api/documents';
import { useToast } from '../components/Toast';

const DEFAULT_TITLE = 'Untitled document';

interface TitleInputProps {
  documentId: string;
  title: string;
  readOnly: boolean;
  onRenamed: (title: string) => void;
}

/** Inline document title: saves on Enter or blur, Escape reverts. Empty titles fall back to the default. */
export function TitleInput({ documentId, title, readOnly, onRenamed }: TitleInputProps) {
  const [value, setValue] = useState(title);
  const rename = useRenameDocument();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const savedTitle = useRef(title);

  useEffect(() => {
    savedTitle.current = title;
    setValue(title);
  }, [title]);

  const commit = () => {
    const next = value.trim() || DEFAULT_TITLE;
    setValue(next);
    if (next === savedTitle.current) return;
    const previous = savedTitle.current;
    savedTitle.current = next;
    onRenamed(next);
    rename.mutate(
      { id: documentId, title: next },
      {
        onError: (err) => {
          savedTitle.current = previous;
          setValue(previous);
          onRenamed(previous);
          toast.error(isApiError(err) ? (err.fieldErrors().title ?? err.message) : 'Could not rename the document');
        },
      },
    );
  };

  return (
    <input
      ref={inputRef}
      value={value}
      readOnly={readOnly}
      maxLength={200}
      aria-label="Document title"
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          inputRef.current?.blur();
        } else if (e.key === 'Escape') {
          setValue(savedTitle.current);
          requestAnimationFrame(() => inputRef.current?.blur());
        }
      }}
      className="w-full min-w-0 truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-lg font-medium text-slate-900 hover:border-slate-200 focus:border-blue-500 focus:outline-none read-only:hover:border-transparent"
    />
  );
}
