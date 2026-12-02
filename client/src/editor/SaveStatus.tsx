import { formatDateTime } from '../lib/time';
import { Spinner } from '../components/Spinner';
import { AlertIcon, CheckIcon } from '../components/Icons';
import type { SaveStatus as Status } from './autosave';

interface SaveStatusProps {
  status: Status;
  lastSavedAt: Date | null;
  /** Server explanation for a failed save, shown as a tooltip and to screen readers. */
  errorMessage?: string;
  onRetry: () => void;
}

/** Compact save indicator for the editor header. Announced politely to screen readers. */
export function SaveStatus({ status, lastSavedAt, errorMessage, onRetry }: SaveStatusProps) {
  return (
    <div aria-live="polite" className="flex items-center gap-1.5 text-sm whitespace-nowrap">
      {status === 'saved' && (
        <span className="flex items-center gap-1.5 text-slate-500" title={lastSavedAt ? `Saved ${formatDateTime(lastSavedAt)}` : undefined}>
          <CheckIcon className="h-4 w-4 text-green-600" />
          {lastSavedAt ? 'All changes saved' : 'Saved'}
        </span>
      )}
      {status === 'unsaved' && <span className="text-slate-500">Unsaved changes</span>}
      {status === 'saving' && (
        <span className="flex items-center gap-1.5 text-slate-500">
          <Spinner className="h-3.5 w-3.5" />
          Saving…
        </span>
      )}
      {status === 'error' && (
        <span className="flex items-center gap-1.5 text-red-700" title={errorMessage}>
          <AlertIcon className="h-4 w-4" />
          Couldn’t save
          {errorMessage && <span className="sr-only">: {errorMessage}</span>}
          <button
            type="button"
            onClick={onRetry}
            className="rounded font-medium underline underline-offset-2 hover:text-red-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            Retry
          </button>
        </span>
      )}
      {status === 'conflict' && (
        <span className="flex items-center gap-1.5 text-amber-700">
          <AlertIcon className="h-4 w-4" />
          Not saved — newer version exists
        </span>
      )}
    </div>
  );
}
