/** Error returned by the API, parsed from `{ error: { code, message, details } }`. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field-level validation messages keyed by path, when the server returned VALIDATION details. */
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as { path?: unknown; message?: unknown }[]) {
      if (typeof d.path === 'string' && typeof d.message === 'string' && !(d.path in out)) out[d.path] = d.message;
    }
    return out;
  }
}

export const isApiError = (err: unknown, status?: number): err is ApiError =>
  err instanceof ApiError && (status === undefined || err.status === status);

/**
 * True only when the server says the user lacks access to a document: 403 FORBIDDEN (role too low)
 * or 404 NOT_FOUND (no access, or deleted). Other 403s, such as BAD_ORIGIN from the CSRF check, are
 * request problems, not permission changes.
 */
export const isDocumentAccessError = (err: unknown): err is ApiError =>
  isApiError(err) &&
  ((err.status === 403 && err.code === 'FORBIDDEN') || (err.status === 404 && err.code === 'NOT_FOUND'));

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

/** Same-origin JSON request to the API. Throws ApiError for non-2xx responses and network failures. */
export async function apiFetch<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && !(body instanceof FormData) && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'Unable to reach the server. Check your connection and try again.');
  }

  if (res.status === 204) return undefined as T;

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    // A 413 without an API error body comes from the hosting platform's request size limit,
    // which rejects the request before it reaches the server.
    const fallback = res.status === 413 ? 'This request is too large to send.' : `Request failed (${res.status})`;
    throw new ApiError(res.status, error?.code ?? 'HTTP_ERROR', error?.message ?? fallback, error?.details);
  }
  return data as T;
}
