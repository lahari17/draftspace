import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { SESSION_COOKIE, hashToken, sessionCookieOptions } from '../src/auth/session.js';
import { TEST_PASSWORD, createUser, prisma, resetDatabase } from './helpers.js';

const ORIGIN = 'http://localhost:5173'; // APP_ORIGIN in .env.test.example

function getSessionCookie(res: request.Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
}

function tokenFrom(cookie: string): string {
  return decodeURIComponent(cookie.split(';')[0]!.split('=')[1]!);
}

async function login(app: ReturnType<typeof createApp>, email = 'alice@example.com', password = TEST_PASSWORD) {
  return request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email, password });
}

let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await resetDatabase();
  app = createApp(); // fresh app => fresh in-memory rate limiter
  await createUser('alice@example.com', 'Alice');
});

describe('POST /api/auth/login', () => {
  it('signs in with valid credentials and sets a secure session cookie', async () => {
    const res = await login(app);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'alice@example.com', name: 'Alice' });
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const cookie = getSessionCookie(res);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=604800/);

    // Only the token hash is stored.
    const token = tokenFrom(cookie!);
    const sessions = await prisma.session.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.tokenHash).toBe(hashToken(token));
    expect(sessions[0]!.tokenHash).not.toBe(token);
  });

  it('treats email case-insensitively and trims whitespace', async () => {
    const res = await login(app, '  ALICE@Example.com ');
    expect(res.status).toBe(200);
  });

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const wrongPassword = await login(app, 'alice@example.com', 'nope-nope');
    const unknownEmail = await login(app, 'nobody@example.com', TEST_PASSWORD);
    for (const res of [wrongPassword, unknownEmail]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password' });
      expect(getSessionCookie(res)).toBeUndefined();
    }
    expect(await prisma.session.count()).toBe(0);
  });

  it('validates the request body', async () => {
    const res = await request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION');
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['email', 'password']));
  });

  it('rejects cross-origin requests', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'alice@example.com', password: TEST_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('BAD_ORIGIN');
    expect(await prisma.session.count()).toBe(0);
  });

  it('rejects non-JSON bodies (e.g. cross-site form posts)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('email=alice@example.com&password=x');
    expect(res.status).toBe(415);
  });

  it('rate-limits repeated failed attempts but not successful ones', async () => {
    for (let i = 0; i < 3; i++) expect((await login(app)).status).toBe(200);
    for (let i = 0; i < 10; i++) expect((await login(app, 'alice@example.com', 'wrong-password')).status).toBe(401);
    const blocked = await login(app);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });
});

describe('session lifecycle', () => {
  it('GET /api/auth/me requires a session', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /api/auth/me returns the signed-in user', async () => {
    const cookie = getSessionCookie(await login(app))!;
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'alice@example.com', name: 'Alice' });
  });

  it('rejects unknown session tokens', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', `${SESSION_COOKIE}=forged-token`);
    expect(res.status).toBe(401);
  });

  it('logout deletes the session so the cookie can no longer be used', async () => {
    const cookie = getSessionCookie(await login(app))!;
    const out = await request(app).post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(getSessionCookie(out)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(await prisma.session.count()).toBe(0);

    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(401);
  });

  it('logout only ends the current session', async () => {
    const first = getSessionCookie(await login(app))!;
    const second = getSessionCookie(await login(app))!;
    await request(app).post('/api/auth/logout').set('Origin', ORIGIN).set('Cookie', first);
    expect((await request(app).get('/api/auth/me').set('Cookie', second)).status).toBe(200);
  });

  it('rejects and deletes expired sessions', async () => {
    const cookie = getSessionCookie(await login(app))!;
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(res.status).toBe(401);
    expect(await prisma.session.count()).toBe(0);
  });

  it('prunes a user\'s expired sessions on the next login', async () => {
    await login(app);
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await login(app);
    expect(await prisma.session.count()).toBe(1);
  });
});

describe('sessionCookieOptions', () => {
  it('marks cookies Secure only in production', () => {
    expect(sessionCookieOptions(true).secure).toBe(true);
    expect(sessionCookieOptions(false).secure).toBe(false);
    expect(sessionCookieOptions(true)).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });
});
