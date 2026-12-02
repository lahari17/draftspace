import type { Request, RequestHandler, Response } from 'express';
import { ipKeyGenerator } from 'express-rate-limit';
import { prisma } from '../db.js';
import { AppError } from './AppError.js';

/**
 * Fixed-window rate limiting with counters in PostgreSQL, shared by every server instance.
 *
 * Serverless platforms (Vercel Fluid compute) run several short-lived instances that share no
 * memory, so in-memory counters would reset on cold starts and be split across instances.
 *
 * - Atomic: one INSERT … ON CONFLICT DO UPDATE per hit. PostgreSQL locks the row, so concurrent
 *   requests always receive distinct, increasing counts and the limit cannot be overshot.
 * - The window and expiry use the database clock, so instances never disagree on time. resetAt
 *   is a UTC `timestamp` like every Prisma DateTime, compared with timezone('UTC', now()), so the
 *   database session's time zone does not matter.
 * - Refunds are awaited before the response is sent. (express-rate-limit refunds successful
 *   requests after the response, which a serverless instance may never get to run.)
 * - Expired rows are deleted by pruneExpiredRecords (src/maintenance.ts).
 */
export interface RateLimitHit {
  hits: number;
  /** Seconds until this window ends. */
  resetSeconds: number;
}

export async function hit(key: string, windowMs: number): Promise<RateLimitHit> {
  // now() is fixed for the whole statement (transaction start time), so every use below agrees.
  const [row] = await prisma.$queryRaw<RateLimitHit[]>`
    INSERT INTO "RateLimit" ("key", "hits", "resetAt")
    VALUES (${key}, 1, timezone('UTC', now()) + ${windowMs}::int * interval '1 millisecond')
    ON CONFLICT ("key") DO UPDATE SET
      "hits"    = CASE WHEN "RateLimit"."resetAt" <= timezone('UTC', now()) THEN 1 ELSE "RateLimit"."hits" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= timezone('UTC', now()) THEN EXCLUDED."resetAt" ELSE "RateLimit"."resetAt" END
    RETURNING "hits",
      -- Capped at the window: resetAt is stored with millisecond rounding while now() has
      -- microseconds, so a fresh window can measure a fraction over its length.
      LEAST(CEIL(${windowMs}::int / 1000.0),
            GREATEST(0, CEIL(EXTRACT(EPOCH FROM ("resetAt" - timezone('UTC', now())))))
      )::int AS "resetSeconds"`;
  if (!row) throw new Error('Rate limit update returned no row');
  return row;
}

/** Gives back one hit in the current window (never below zero, never into an expired window). */
export async function refund(key: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "RateLimit" SET "hits" = "hits" - 1
    WHERE "key" = ${key} AND "hits" > 0 AND "resetAt" > timezone('UTC', now())`;
}

export async function deleteExpiredRateLimits(): Promise<number> {
  return prisma.$executeRaw`DELETE FROM "RateLimit" WHERE "resetAt" <= timezone('UTC', now())`;
}

/** Client IP key; IPv6 addresses are grouped by /56 so one host cannot rotate through its range. */
export function clientIpKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? 'unknown');
}

export interface RateLimiterOptions {
  /** Prefix that keeps different limiters' counters apart, e.g. "login". */
  name: string;
  limit: number;
  windowMs: number;
  key: (req: Request) => string;
  error: () => AppError;
}

export interface RateLimiter {
  /** Counts the request; responds 429 (with Retry-After) once the window's limit is exceeded. */
  middleware: RequestHandler;
  /** Un-counts the current request, e.g. after a successful sign-in. Await before responding. */
  refund: (req: Request) => Promise<void>;
}

export function createRateLimiter({ name, limit, windowMs, key, error }: RateLimiterOptions): RateLimiter {
  const keyFor = (req: Request) => `${name}:${key(req)}`;

  const setHeaders = (res: Response, { hits, resetSeconds }: RateLimitHit) => {
    res.set('RateLimit-Policy', `${limit};w=${Math.round(windowMs / 1000)}`);
    res.set('RateLimit', `limit=${limit}, remaining=${Math.max(0, limit - hits)}, reset=${resetSeconds}`);
  };

  const middleware: RequestHandler = async (req, res, next) => {
    const result = await hit(keyFor(req), windowMs);
    setHeaders(res, result);
    const { resetSeconds } = result;
    if (result.hits > limit) {
      res.set('Retry-After', String(Math.max(1, resetSeconds)));
      return next(error());
    }
    next();
  };

  return { middleware, refund: (req) => refund(keyFor(req)) };
}
