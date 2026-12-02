import { prisma } from './db.js';
import { deleteExpiredRateLimits } from './lib/rateLimit.js';

/**
 * Housekeeping for expired rows. There is no long-running process on serverless hosting to run a
 * timer, so cleanup piggybacks on sign-ins (see maybePruneExpiredRecords), throttled per instance.
 * Expired sessions are already rejected (and deleted) when presented, so a delay here never
 * extends access; it only bounds table growth.
 */
export const PRUNE_INTERVAL_MS = 10 * 60 * 1000;

export interface PruneResult {
  sessions: number;
  rateLimits: number;
}

/** Deletes every expired session and rate-limit counter. Uses indexes on expiresAt / resetAt. */
export async function pruneExpiredRecords(): Promise<PruneResult> {
  const { count: sessions } = await prisma.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  const rateLimits = await deleteExpiredRateLimits();
  return { sessions, rateLimits };
}

let lastPruneAt = 0;

/**
 * Runs pruneExpiredRecords at most once per PRUNE_INTERVAL_MS per instance. Awaited by the caller
 * (work after a serverless response may never run), and failures are logged, never surfaced:
 * cleanup must not break sign-in.
 */
export async function maybePruneExpiredRecords(now = Date.now()): Promise<void> {
  if (now - lastPruneAt < PRUNE_INTERVAL_MS) return;
  lastPruneAt = now;
  try {
    await pruneExpiredRecords();
  } catch (err) {
    console.error('Pruning expired records failed', err);
  }
}

/** Test hook: forget when the last prune ran. */
export function resetPruneThrottle(): void {
  lastPruneAt = 0;
}
