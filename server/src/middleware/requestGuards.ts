import type { RequestHandler } from 'express';
import { AppError } from '../lib/AppError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defense in depth (session cookies are already SameSite=Lax): browsers send an Origin header
 * on state-changing requests, so any origin not in the explicit allowlist is rejected.
 * If Origin is absent, a browser's Sec-Fetch-Site header still identifies cross-site requests.
 * Requests with neither (non-browser clients such as curl) are not CSRF vectors and are allowed.
 */
export function originCheck(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    const crossSite = origin === undefined ? req.get('sec-fetch-site') === 'cross-site' : !allowed.has(origin);
    if (crossSite) {
      return next(new AppError(403, 'BAD_ORIGIN', 'Cross-origin request rejected'));
    }
    next();
  };
}

/**
 * State-changing requests that carry a body must be JSON, or multipart on the upload routes listed in
 * `multipartPaths` only. This keeps "simple" cross-site form posts (text/plain, urlencoded, and
 * multipart everywhere else) from ever reaching handlers.
 */
export function requireJsonBody({ multipartPaths = [] }: { multipartPaths?: string[] } = {}): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const hasBody = req.get('content-length') !== undefined && req.get('content-length') !== '0';
    const chunked = req.get('transfer-encoding') !== undefined;
    if (!hasBody && !chunked) return next();
    if (req.is('application/json')) return next();
    if (req.is('multipart/form-data') && multipartPaths.includes(req.path)) return next();
    next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body must be JSON'));
  };
}
