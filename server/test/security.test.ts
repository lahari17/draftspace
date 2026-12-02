import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env, loadEnv } from '../src/config/env.js';
import { IMPORT_LIMIT } from '../src/imports/import.routes.js';
import { TEST_ORIGIN, TEST_PASSWORD, createUser, resetDatabase, signIn } from './helpers.js';

let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  app = createApp();
  await resetDatabase(); // also clears the database-backed rate-limit counters
  await createUser('alice@example.com', 'Alice');
  await createUser('bob@example.com', 'Bob');
});

const sessionCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('ds_session='))!.split(';')[0]!;

describe('security headers', () => {
  it('sends a strict Content-Security-Policy without inline styles or scripts', async () => {
    const res = await request(app).get('/api/health');
    const csp = res.headers['content-security-policy'] as string;
    const directives = Object.fromEntries(
      csp.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values.join(' ')]),
    );
    expect(directives).toMatchObject({
      'default-src': "'self'",
      'script-src': "'self'",
      'script-src-attr': "'none'",
      'style-src': "'self'",
      'img-src': "'self' data:",
      'connect-src': "'self'",
      'object-src': "'none'",
      'base-uri': "'self'",
      'form-action': "'self'",
      'frame-ancestors': "'none'",
    });
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    // Only in production (local http would otherwise be upgraded to https).
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('marks every API response as non-cacheable, including errors', async () => {
    expect((await request(app).get('/api/health')).headers['cache-control']).toBe('no-store');
    expect((await request(app).get('/api/auth/me')).headers['cache-control']).toBe('no-store');
    const alice = await signIn(app, 'alice@example.com');
    const created = await alice.post('/api/documents').send({ title: 'Private' });
    expect((await alice.get(`/api/documents/${created.body.document.id}`)).headers['cache-control']).toBe('no-store');
  });
});

describe('allowed origins', () => {
  const DATABASE_URL = 'postgresql://u:p@localhost:5432/db';

  it('production allows only APP_ORIGIN (normalized), never local origins', () => {
    const cfg = loadEnv({ NODE_ENV: 'production', DATABASE_URL, APP_ORIGIN: 'https://draftspace.vercel.app/', PORT: '3000' });
    expect(cfg.APP_ORIGIN).toBe('https://draftspace.vercel.app');
    expect(cfg.ALLOWED_ORIGINS).toEqual(['https://draftspace.vercel.app']);
  });

  it('development allows the Vite dev server and the compiled app served by this server', () => {
    const cfg = loadEnv({ NODE_ENV: 'development', DATABASE_URL, APP_ORIGIN: 'http://localhost:5173', PORT: '3000' });
    expect(cfg.ALLOWED_ORIGINS).toEqual(['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:3000']);
  });

  it('accepts sign-in and saves from both the Vite origin and the compiled same-origin app', async () => {
    for (const origin of [TEST_ORIGIN, `http://localhost:${env.PORT}`, `http://127.0.0.1:${env.PORT}`]) {
      const agent = request.agent(app).set('Origin', origin);
      const login = await agent.post('/api/auth/login').send({ email: 'alice@example.com', password: TEST_PASSWORD });
      expect(login.status, origin).toBe(200);
      const created = await agent.post('/api/documents').send({ title: 'Doc' });
      expect(created.status, origin).toBe(201);
      const saved = await agent
        .patch(`/api/documents/${created.body.document.id}`)
        .send({ content: { type: 'doc', content: [{ type: 'paragraph' }] }, version: 1 });
      expect(saved.status, origin).toBe(200);
    }
  });

  it('still rejects every other origin, including other local ports and "null"', async () => {
    for (const origin of ['https://evil.example', 'http://localhost:4000', 'http://localhost', 'https://localhost:3000', 'null']) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ email: 'alice@example.com', password: TEST_PASSWORD });
      expect(res.status, origin).toBe(403);
      expect(res.body.error.code, origin).toBe('BAD_ORIGIN');
    }
  });
});

describe('cross-site request defenses', () => {
  it('accepts multipart bodies only on the import route', async () => {
    const alice = await signIn(app, 'alice@example.com');
    const multipartCreate = await alice.post('/api/documents').field('title', 'Via form');
    expect(multipartCreate.status).toBe(415);
    const created = await alice.post('/api/documents').send({ title: 'Doc' });
    const multipartPatch = await alice.patch(`/api/documents/${created.body.document.id}`).field('title', 'x');
    expect(multipartPatch.status).toBe(415);
    const multipartShare = await alice
      .put(`/api/documents/${created.body.document.id}/shares`)
      .field('email', 'bob@example.com')
      .field('role', 'editor');
    expect(multipartShare.status).toBe(415);
  });

  it('rejects requests the browser marks as cross-site, even without an Origin header', async () => {
    const alice = await signIn(app, 'alice@example.com');
    const created = await alice.post('/api/documents').send({ title: 'Doc' });
    const id = created.body.document.id as string;

    const cookie = sessionCookie(
      await request(app).post('/api/auth/login').send({ email: 'alice@example.com', password: TEST_PASSWORD }),
    );
    const crossSite = await request(app)
      .delete(`/api/documents/${id}`)
      .set('Cookie', cookie)
      .set('Sec-Fetch-Site', 'cross-site');
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.error.code).toBe('BAD_ORIGIN');

    // Same-origin browser requests and non-browser clients (no Origin, no Sec-Fetch-Site) still work.
    const sameOrigin = await request(app)
      .patch(`/api/documents/${id}`)
      .set('Cookie', cookie)
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ title: 'Renamed' });
    expect(sameOrigin.status).toBe(200);
    expect((await request(app).get(`/api/documents/${id}`).set('Cookie', cookie)).status).toBe(200);
  });
});

describe('session rotation', () => {
  it('invalidates the previous session cookie when signing in again', async () => {
    const first = await request(app).post('/api/auth/login').set('Origin', TEST_ORIGIN)
      .send({ email: 'alice@example.com', password: TEST_PASSWORD });
    const oldCookie = sessionCookie(first);

    const second = await request(app).post('/api/auth/login').set('Origin', TEST_ORIGIN).set('Cookie', oldCookie)
      .send({ email: 'bob@example.com', password: TEST_PASSWORD });
    const newCookie = sessionCookie(second);
    expect(newCookie).not.toBe(oldCookie);

    expect((await request(app).get('/api/auth/me').set('Cookie', oldCookie)).status).toBe(401);
    const me = await request(app).get('/api/auth/me').set('Cookie', newCookie);
    expect(me.body.user.email).toBe('bob@example.com');
  });
});

describe('import rate limit', () => {
  it(`allows ${IMPORT_LIMIT} imports per user per window, then 429; other users are unaffected`, async () => {
    const alice = await signIn(app, 'alice@example.com');
    const importFile = (agent: typeof alice, n: number) =>
      agent.post('/api/documents/import').attach('file', Buffer.from(`Note ${n}`), { filename: `n${n}.txt`, contentType: 'text/plain' });

    for (let n = 0; n < IMPORT_LIMIT; n++) {
      expect((await importFile(alice, n)).status).toBe(201);
    }
    const limited = await importFile(alice, IMPORT_LIMIT);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('TOO_MANY_IMPORTS');

    const bob = await signIn(app, 'bob@example.com');
    expect((await importFile(bob, 0)).status).toBe(201);
  }, 60_000);
});
