import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

describe('app shell', () => {
  const app = createApp();

  it('GET /api/health returns ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('unknown API routes return a JSON 404', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('malformed JSON bodies return 400 BAD_JSON', async () => {
    const res = await request(app).post('/api/health').set('Content-Type', 'application/json').send('{not json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });

  it('sets security headers and hides x-powered-by', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });
});

describe('loadEnv', () => {
  it('applies defaults', () => {
    const cfg = loadEnv({});
    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.APP_ENV).toBe('development');
    expect(cfg.PORT).toBe(3000);
  });

  it('requires APP_ORIGIN in production', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/APP_ORIGIN/);
    expect(loadEnv({ NODE_ENV: 'production', APP_ORIGIN: 'https://x.onrender.com' }).APP_ORIGIN).toBe(
      'https://x.onrender.com',
    );
  });

  it('rejects invalid values', () => {
    expect(() => loadEnv({ PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadEnv({ APP_ENV: 'staging' })).toThrow(/APP_ENV/);
  });
});
