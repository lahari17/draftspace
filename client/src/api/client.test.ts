import { describe, expect, it, vi } from 'vitest';
import { mockApi } from '../test/mockApi';
import { ApiError, apiFetch, isDocumentAccessError } from './client';

describe('isDocumentAccessError', () => {
  it('matches only permission responses, not other 403s', () => {
    expect(isDocumentAccessError(new ApiError(403, 'FORBIDDEN', 'View only'))).toBe(true);
    expect(isDocumentAccessError(new ApiError(404, 'NOT_FOUND', 'Document not found'))).toBe(true);
    expect(isDocumentAccessError(new ApiError(403, 'BAD_ORIGIN', 'Cross-origin request rejected'))).toBe(false);
    expect(isDocumentAccessError(new ApiError(404, 'HTTP_ERROR', 'Request failed (404)'))).toBe(false);
    expect(isDocumentAccessError(new ApiError(500, 'INTERNAL', 'Oops'))).toBe(false);
    expect(isDocumentAccessError(new Error('x'))).toBe(false);
  });
});

describe('apiFetch', () => {
  it('sends JSON and returns the parsed body', async () => {
    const fetchMock = mockApi({ 'POST /api/echo': (body) => ({ status: 200, body: { got: body } }) });
    await expect(apiFetch('/echo', { method: 'POST', body: { a: 1 } })).resolves.toEqual({ got: { a: 1 } });

    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.credentials).toBe('same-origin');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('returns undefined for 204 responses', async () => {
    mockApi({ 'POST /api/auth/logout': () => ({ status: 204 }) });
    await expect(apiFetch('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('throws ApiError with the server error code, message and field errors', async () => {
    mockApi({
      'POST /api/auth/login': () => ({
        status: 400,
        body: {
          error: {
            code: 'VALIDATION',
            message: 'Some fields are invalid',
            details: [{ path: 'email', message: 'Enter a valid email address' }],
          },
        },
      }),
    });
    const err = await apiFetch('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, code: 'VALIDATION', message: 'Some fields are invalid' });
    expect((err as ApiError).fieldErrors()).toEqual({ email: 'Enter a valid email address' });
  });

  it('turns network failures into a friendly ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiFetch('/auth/me')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('handles non-JSON error responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Bad gateway', { status: 502 })));
    await expect(apiFetch('/auth/me')).rejects.toMatchObject({ status: 502, code: 'HTTP_ERROR' });
  });

  it('explains a platform 413 (request body over the hosting limit) that has no API error body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Request Entity Too Large', { status: 413 })));
    await expect(apiFetch('/documents/import', { method: 'POST', body: new FormData() })).rejects.toMatchObject({
      status: 413,
      code: 'HTTP_ERROR',
      message: 'This request is too large to send.',
    });
  });
});
