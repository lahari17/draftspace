import { useEffect, useState } from 'react';

type ApiStatus = 'checking' | 'ok' | 'unreachable';

/** Placeholder shell for milestone M0: confirms the client builds and can reach the API. */
export function App() {
  const [status, setStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then((res) => setStatus(res.ok ? 'ok' : 'unreachable'))
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setStatus('unreachable');
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">DraftSpace</h1>
      <p className="text-slate-600">Create, edit and share documents.</p>
      <p role="status" className="text-sm text-slate-500">
        API status:{' '}
        <span className={status === 'ok' ? 'text-green-700' : status === 'unreachable' ? 'text-red-700' : ''}>
          {status}
        </span>
      </p>
    </main>
  );
}
