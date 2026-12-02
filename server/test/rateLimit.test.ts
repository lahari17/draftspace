import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { LOGIN_LIMIT } from '../src/auth/auth.routes.js';
import { deleteExpiredRateLimits, hit, refund } from '../src/lib/rateLimit.js';
import { PRUNE_INTERVAL_MS, maybePruneExpiredRecords, pruneExpiredRecords, resetPruneThrottle } from '../src/maintenance.js';
import { TEST_ORIGIN, TEST_PASSWORD, createUser, prisma, resetDatabase } from './helpers.js';

const WINDOW = 60_000;

beforeEach(async () => {
  await resetDatabase();
  resetPruneThrottle();
});

describe('database-backed rate limit counters', () => {
  it('counts atomically: concurrent hits on one key get distinct, consecutive counts', async () => {
    const results = await Promise.all(Array.from({ length: 25 }, () => hit('t:concurrent', WINDOW)));
    expect(results.map((r) => r.hits).sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    // All hits share one window that ends about WINDOW from now.
    for (const r of results) expect(r.resetSeconds).toBeGreaterThanOrEqual(WINDOW / 1000 - 2);
    for (const r of results) expect(r.resetSeconds).toBeLessThanOrEqual(WINDOW / 1000);
    expect((await prisma.rateLimit.findUnique({ where: { key: 't:concurrent' } }))?.hits).toBe(25);
  });

  it('keys are independent', async () => {
    await hit('t:a', WINDOW);
    await hit('t:a', WINDOW);
    expect((await hit('t:b', WINDOW)).hits).toBe(1);
  });

  it('starts a new window once the previous one has expired', async () => {
    await hit('t:window', 1);
    await new Promise((r) => setTimeout(r, 20));
    const next = await hit('t:window', WINDOW);
    expect(next.hits).toBe(1);
    expect(next.resetSeconds).toBeGreaterThan(WINDOW / 1000 - 2);
  });

  it('stores resetAt in UTC, consistent with Prisma DateTimes whatever the session time zone', async () => {
    // The local test database may run in a non-UTC time zone (e.g. America/Los_Angeles); Neon uses UTC.
    const before = Date.now();
    await hit('t:utc', WINDOW);
    const row = await prisma.rateLimit.findUnique({ where: { key: 't:utc' } });
    expect(row!.resetAt.getTime()).toBeGreaterThanOrEqual(before + WINDOW - 2000);
    expect(row!.resetAt.getTime()).toBeLessThanOrEqual(Date.now() + WINDOW + 2000);
  });

  it('refunds never go below zero or touch an expired window', async () => {
    await hit('t:refund', WINDOW);
    await refund('t:refund');
    await refund('t:refund');
    expect((await prisma.rateLimit.findUnique({ where: { key: 't:refund' } }))?.hits).toBe(0);

    await hit('t:expired', 1);
    await new Promise((r) => setTimeout(r, 20));
    await refund('t:expired');
    expect((await prisma.rateLimit.findUnique({ where: { key: 't:expired' } }))?.hits).toBe(1);
  });
});

describe('rate limits across server instances', () => {
  const attempt = (app: ReturnType<typeof createApp>, password: string) =>
    request(app).post('/api/auth/login').set('Origin', TEST_ORIGIN).send({ email: 'alice@example.com', password });

  beforeEach(async () => {
    await createUser('alice@example.com', 'Alice');
  });

  it('two app instances (as on separate serverless instances) share one login limit', async () => {
    const a = createApp();
    const b = createApp();
    for (let i = 0; i < LOGIN_LIMIT; i++) {
      expect((await attempt(i % 2 ? a : b, 'wrong-password')).status).toBe(401);
    }
    const blockedA = await attempt(a, TEST_PASSWORD);
    const blockedB = await attempt(b, TEST_PASSWORD);
    expect([blockedA.status, blockedB.status]).toEqual([429, 429]);
    expect(Number(blockedA.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('parallel failed guesses cannot overshoot the login limit', async () => {
    const app = createApp();
    const results = await Promise.all(Array.from({ length: LOGIN_LIMIT + 5 }, () => attempt(app, 'wrong-password')));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(LOGIN_LIMIT);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });

  it('refunds successful sign-ins before responding, so they never count', async () => {
    const app = createApp();
    for (let i = 0; i < LOGIN_LIMIT + 5; i++) expect((await attempt(app, TEST_PASSWORD)).status).toBe(200);
    const counters = await prisma.rateLimit.findMany({ where: { key: { startsWith: 'login:' } } });
    expect(counters.map((c) => c.hits)).toEqual([0]);
  });
});

describe('expired record cleanup', () => {
  async function seedExpiredAndLive() {
    const user = await createUser('alice@example.com', 'Alice');
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 60_000);
    await prisma.session.createMany({
      data: [
        { tokenHash: 'expired-1', userId: user.id, expiresAt: past },
        { tokenHash: 'expired-2', userId: user.id, expiresAt: past },
        { tokenHash: 'live', userId: user.id, expiresAt: future },
      ],
    });
    await prisma.rateLimit.createMany({
      data: [
        { key: 'login:old', hits: 3, resetAt: past },
        { key: 'login:current', hits: 1, resetAt: future },
      ],
    });
  }

  it('deletes only expired sessions and rate-limit counters, for all users', async () => {
    await seedExpiredAndLive();
    expect(await pruneExpiredRecords()).toEqual({ sessions: 2, rateLimits: 1 });
    expect((await prisma.session.findMany()).map((s) => s.tokenHash)).toEqual(['live']);
    expect((await prisma.rateLimit.findMany()).map((r) => r.key)).toEqual(['login:current']);
    expect(await deleteExpiredRateLimits()).toBe(0);
  });

  it('runs on sign-in, throttled per instance', async () => {
    await seedExpiredAndLive();
    const app = createApp();
    const login = () =>
      request(app).post('/api/auth/login').set('Origin', TEST_ORIGIN).send({ email: 'alice@example.com', password: TEST_PASSWORD });

    expect((await login()).status).toBe(200);
    expect(await prisma.session.count({ where: { expiresAt: { lte: new Date() } } })).toBe(0);
    expect(await prisma.rateLimit.count({ where: { key: 'login:old' } })).toBe(0);

    // Within the interval, nothing is pruned again; after it, pruning resumes.
    await prisma.rateLimit.create({ data: { key: 'login:old2', hits: 1, resetAt: new Date(Date.now() - 1000) } });
    await maybePruneExpiredRecords(Date.now() + 1000);
    expect(await prisma.rateLimit.count({ where: { key: 'login:old2' } })).toBe(1);
    await maybePruneExpiredRecords(Date.now() + PRUNE_INTERVAL_MS + 1000);
    expect(await prisma.rateLimit.count({ where: { key: 'login:old2' } })).toBe(0);
  });
});
