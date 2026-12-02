import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../lib/AppError.js';
import { clientIpKey, createRateLimiter } from '../lib/rateLimit.js';
import { maybePruneExpiredRecords } from '../maintenance.js';
import { currentUser, requireAuth } from '../middleware/requireAuth.js';
import { authenticate } from './auth.service.js';
import { SESSION_COOKIE, createSession, deleteSession, sessionCookieOptions } from './session.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  password: z.string().min(1, 'Enter your password').max(200),
});

export const LOGIN_LIMIT = 10;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

export function authRouter() {
  const router = Router();
  const cookieOptions = sessionCookieOptions(env.NODE_ENV === 'production');
  const { maxAge: _maxAge, ...clearCookieOptions } = cookieOptions;

  // Every attempt is counted atomically up front (so parallel guesses cannot overshoot the limit);
  // a successful sign-in is refunded, so in effect only failed attempts count.
  const loginLimiter = createRateLimiter({
    name: 'login',
    limit: LOGIN_LIMIT,
    windowMs: LOGIN_WINDOW_MS,
    key: clientIpKey,
    error: () => new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many sign-in attempts. Please wait a few minutes and try again.'),
  });

  router.post('/login', loginLimiter.middleware, async (req, res) => {
    const { email, password } = loginSchema.parse(req.body ?? {});
    const user = await authenticate(email, password);
    await loginLimiter.refund(req);
    // Rotate: a session cookie the browser already held is invalidated, never reused or left behind.
    const previous: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof previous === 'string' && previous) await deleteSession(previous);
    const token = await createSession(user.id);
    await maybePruneExpiredRecords();
    res.cookie(SESSION_COOKIE, token, cookieOptions);
    res.json({ user });
  });

  router.post('/logout', async (req, res) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token) await deleteSession(token);
    res.clearCookie(SESSION_COOKIE, clearCookieOptions);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: currentUser(req) });
  });

  return router;
}
