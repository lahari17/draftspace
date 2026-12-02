import type { RequestHandler } from 'express';
import { AppError } from '../lib/AppError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defense in depth (session cookies are already SameSite=Lax): browsers send an Origin header
 * on cross-origin state-changing requests, so any mismatch with the app's own origin is rejected.
 * Requests without Origin (non-browser clients such as curl) are not CSRF vectors and are allowed.
 */
export function originCheck(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    if (origin !== undefined && origin !== appOrigin) {
      return next(new AppError(403, 'BAD_ORIGIN', 'Cross-origin request rejected'));
    }
    next();
  };
}

/**
 * State-changing requests that carry a body must be JSON (or multipart for uploads). This blocks
 * "simple" cross-site form posts (text/plain, urlencoded) from ever reaching handlers.
 */
export const requireJsonBody: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const hasBody = req.get('content-length') !== undefined && req.get('content-length') !== '0';
  const chunked = req.get('transfer-encoding') !== undefined;
  if ((hasBody || chunked) && !req.is(['application/json', 'multipart/form-data'])) {
    return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body must be JSON'));
  }
  next();
};
