import type { Request, RequestHandler } from 'express';
import { SESSION_COOKIE, findSessionUser, sessionCookieOptions, type AuthUser } from '../auth/session.js';
import { env } from '../config/env.js';
import { unauthorized } from '../lib/AppError.js';

/** Rejects the request with 401 unless it carries a valid session cookie; sets req.user. */
export const requireAuth: RequestHandler = async (req, res, next) => {
  const token: unknown = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string' || token.length === 0) return next(unauthorized());

  const user = await findSessionUser(token);
  if (!user) {
    const { maxAge: _maxAge, ...clearOptions } = sessionCookieOptions(env.NODE_ENV === 'production');
    res.clearCookie(SESSION_COOKIE, clearOptions);
    return next(unauthorized('Your session has expired. Please sign in again.'));
  }

  req.user = user;
  next();
};

/** The authenticated user; only call in handlers behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
