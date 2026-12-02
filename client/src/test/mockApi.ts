import { vi } from 'vitest';

type Handler = (body: unknown) => { status: number; body?: unknown };

/**
 * Stubs global fetch with handlers keyed by "METHOD /api/path" (query string included).
 * Unmatched requests return 404 so missing mocks are obvious.
 */
export function mockApi(handlers: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
    const key = `${init?.method ?? 'GET'} ${url}`;
    const handler = handlers[key];
    // JSON bodies are parsed; FormData (uploads) is passed through as-is.
    const requestBody = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body;
    const { status, body } = handler
      ? handler(requestBody)
      : { status: 404, body: { error: { code: 'NOT_FOUND', message: `No mock for ${key}` } } };
    return new Response(status === 204 ? null : JSON.stringify(body ?? {}), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Returns the parsed JSON bodies sent for a given "METHOD /api/path". */
export function requestsTo(fetchMock: ReturnType<typeof mockApi>, key: string): unknown[] {
  return fetchMock.mock.calls
    .filter(([input, init]) => `${init?.method ?? 'GET'} ${String(input)}` === key)
    .map(([, init]) => (typeof init?.body === 'string' ? JSON.parse(init.body) : undefined));
}
