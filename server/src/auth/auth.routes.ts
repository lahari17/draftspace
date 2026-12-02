import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../lib/AppError.js';
import { currentUser, requireAuth } from '../middleware/requireAuth.js';
import { authenticate } from './auth.service.js';
import { SESSION_COOKIE, createSession, deleteSession, sessionCookieOptions } from './session.js';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  password: z.string().min(1, 'Enter your password').max(200),
});

export function authRouter() {
  const router = Router();
  const cookieOptions = sessionCookieOptions(env.NODE_ENV === 'production');
  const { maxAge: _maxAge, ...clearCookieOptions } = cookieOptions;

  // Count only failed attempts, so normal sign-ins never lock anyone out.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many sign-in attempts. Please wait a few minutes and try again.')),
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const { email, password } = loginSchema.parse(req.body ?? {});
    const user = await authenticate(email, password);
    // Rotate: a session cookie the browser already held is invalidated, never reused or left behind.
    const previous: unknown = req.cookies?.[SESSION_COOKIE];
    if (typeof previous === 'string' && previous) await deleteSession(previous);
    const token = await createSession(user.id);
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
