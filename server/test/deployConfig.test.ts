import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MIN_PROD_PASSWORD_LENGTH, resolveSeedConfig } from '../prisma/seed.js';
import { helmetOptions } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

const LOCAL = 'postgresql://u:p@localhost:5432/draftspace_dev';
const NEON = 'postgresql://u:p@ep-example-123.us-east-2.aws.neon.tech/draftspace_prod?sslmode=require';
const STRONG = 'x'.repeat(MIN_PROD_PASSWORD_LENGTH);

describe('production APP_ORIGIN', () => {
  it('outside Vercel, an explicit APP_ORIGIN is the only allowed origin (compiled server in production mode)', () => {
    const cfg = loadEnv({ NODE_ENV: 'production', DATABASE_URL: NEON, APP_ORIGIN: 'https://docs.example.com' });
    expect(cfg.ALLOWED_ORIGINS).toEqual(['https://docs.example.com']);
  });

  it('fails fast in production when neither APP_ORIGIN nor Vercel’s variables are set', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: NEON })).toThrow(/APP_ORIGIN is required/);
  });

  it('defaults to the Vite dev server outside production', () => {
    expect(loadEnv({ NODE_ENV: 'development', DATABASE_URL: LOCAL }).APP_ORIGIN).toBe('http://localhost:5173');
  });
});

describe('origins on Vercel (from system environment variables)', () => {
  const vercel = {
    NODE_ENV: 'production',
    DATABASE_URL: NEON,
    VERCEL_PROJECT_PRODUCTION_URL: 'draftspace.vercel.app',
    VERCEL_URL: 'draftspace-abc123-team.vercel.app',
    VERCEL_BRANCH_URL: 'draftspace-git-feature-team.vercel.app',
  };

  it('production: the production domain plus this deployment’s own URL', () => {
    const cfg = loadEnv({ ...vercel, VERCEL_ENV: 'production' });
    expect(cfg.APP_ORIGIN).toBe('https://draftspace.vercel.app');
    expect(cfg.ALLOWED_ORIGINS).toEqual(['https://draftspace.vercel.app', 'https://draftspace-abc123-team.vercel.app']);
  });

  it('preview: the branch URL and deployment URL, never the production domain', () => {
    const cfg = loadEnv({ ...vercel, VERCEL_ENV: 'preview' });
    expect(cfg.APP_ORIGIN).toBe('https://draftspace-git-feature-team.vercel.app');
    expect(cfg.ALLOWED_ORIGINS).toEqual([
      'https://draftspace-git-feature-team.vercel.app',
      'https://draftspace-abc123-team.vercel.app',
    ]);
    expect(cfg.ALLOWED_ORIGINS).not.toContain('https://draftspace.vercel.app');
  });

  it('an explicit APP_ORIGIN (custom domain) is primary; the deployment’s Vercel URLs stay allowed', () => {
    const cfg = loadEnv({ ...vercel, VERCEL_ENV: 'production', APP_ORIGIN: 'https://docs.example.com' });
    expect(cfg.APP_ORIGIN).toBe('https://docs.example.com');
    expect(cfg.ALLOWED_ORIGINS).toEqual([
      'https://docs.example.com',
      'https://draftspace.vercel.app',
      'https://draftspace-abc123-team.vercel.app',
    ]);
  });

  it('ignores Vercel variables outside production mode and for `vercel dev`', () => {
    expect(loadEnv({ ...vercel, NODE_ENV: 'development', VERCEL_ENV: 'preview', DATABASE_URL: LOCAL, PORT: '3000' }).ALLOWED_ORIGINS)
      .toEqual(['http://localhost:5173', 'http://localhost:3000', 'http://127.0.0.1:3000']);
    expect(() => loadEnv({ ...vercel, VERCEL_ENV: 'development' })).toThrow(/APP_ORIGIN is required/);
  });

  it('rejects malformed hostnames instead of trusting them', () => {
    expect(() => loadEnv({ ...vercel, VERCEL_ENV: 'production', VERCEL_URL: 'https://x.vercel.app/path' })).toThrow(/VERCEL_URL/);
  });
});

describe('vercel.json', () => {
  type Header = { key: string; value: string };
  const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as {
    framework: null;
    installCommand: string;
    buildCommand: string;
    outputDirectory: string;
    regions: string[];
    functions: Record<string, { maxDuration?: number }>;
    rewrites: { source: string; destination: string }[];
    headers: { source: string; headers: Header[] }[];
  };

  // Our sources use only literal paths and regex groups (no :params), so as anchored regular
  // expressions they match exactly what Vercel's path-to-regexp matching does.
  const matches = (source: string, pathname: string) => {
    expect(source).not.toMatch(/:[a-z]/i);
    return new RegExp(`^${source}$`).test(pathname);
  };
  const rewriteFor = (pathname: string) => config.rewrites.find((r) => matches(r.source, pathname))?.destination;

  it('sends every /api/* request to the Express function and nothing else', () => {
    for (const p of ['/api/health', '/api/auth/login', '/api/documents/abc/shares/def', '/api/documents/import', '/api/x']) {
      expect(rewriteFor(p), p).toBe('/api');
    }
    for (const p of ['/', '/login', '/shared', '/documents/3f2c', '/apidocs', '/assets/missing.js']) {
      expect(rewriteFor(p), p).toBe('/index.html');
    }
  });

  it('the API rewrite comes first, so API paths can never fall back to index.html', () => {
    expect(config.rewrites[0]).toEqual({ source: '/api/(.*)', destination: '/api' });
    expect(matches(config.rewrites[1]!.source, '/api/auth/me')).toBe(false);
  });

  it('the function entry exists and exports the compiled Express app', () => {
    const [entry] = Object.keys(config.functions);
    expect(entry).toBe('api/index.mjs');
    expect(config.functions[entry!]!.maxDuration).toBe(60);
    const source = readFileSync(path.join(ROOT, entry!), 'utf8');
    expect(source).toContain("import { createApp } from '../server/dist/app.js'");
    expect(source).toContain('export default createApp()');
    // server/dist/app.js is the build output of server/src/app.ts (tsconfig.build.json: src → dist).
    const build = JSON.parse(readFileSync(path.join(ROOT, 'server/tsconfig.build.json'), 'utf8'));
    expect(build.compilerOptions).toMatchObject({ rootDir: 'src', outDir: 'dist' });
    expect(existsSync(path.join(ROOT, 'server/src/app.ts'))).toBe(true);
  });

  it('builds with dev tools, migrates only after a successful build, and serves the Vite output', () => {
    expect(config.framework).toBeNull();
    expect(config.installCommand).toBe('npm ci --include=dev');
    expect(config.buildCommand).toBe('npm run build && npm run db:deploy -w server');
    expect(config.outputDirectory).toBe('client/dist');
    expect(config.regions).toEqual(['cle1']); // next to Neon in AWS us-east-2 (Ohio)
  });

  it('static responses carry exactly the security headers Express (helmet) sends in production', async () => {
    const helmetApp = express();
    helmetApp.use(helmet(helmetOptions(true)));
    helmetApp.get('/', (_req, res) => {
      res.end();
    });
    const res = await request(helmetApp).get('/');
    const IGNORED = new Set(['date', 'connection', 'keep-alive', 'content-length', 'transfer-encoding']);
    const fromHelmet = Object.fromEntries(Object.entries(res.headers).filter(([k]) => !IGNORED.has(k)));

    const rule = config.headers.find((h) => h.source === '/((?!api/).*)')!;
    const fromVercel = Object.fromEntries(rule.headers.map((h) => [h.key.toLowerCase(), h.value]));
    expect(fromVercel).toEqual(fromHelmet);
    expect(fromVercel['content-security-policy']).toContain('upgrade-insecure-requests');
  });

  it('security headers apply to every page route but not to the API (Express sets those)', () => {
    const rule = config.headers.find((h) => h.headers.some((x) => x.key === 'Content-Security-Policy'))!;
    for (const p of ['/', '/index.html', '/documents/abc', '/assets/index-abc.js']) expect(matches(rule.source, p), p).toBe(true);
    expect(matches(rule.source, '/api/health')).toBe(false);
  });

  it('caches hashed assets immutably; index.html keeps Vercel’s revalidate-every-time default', () => {
    const cacheRules = config.headers.filter((h) => h.headers.some((x) => x.key === 'Cache-Control'));
    expect(cacheRules).toEqual([
      { source: '/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ]);
  });
});

describe('Vercel function entry (api/index.mjs)', () => {
  it('serves the API with the same routes and protections as the local server', async () => {
    // vitest.config.ts aliases ../server/dist/app.js to the source, so no build is needed here.
    // @ts-expect-error -- plain JS module outside this TypeScript project (no type declarations)
    const { default: handler } = (await import('../../api/index.mjs')) as { default: express.Express };
    const health = await request(handler).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok', database: 'ok' });
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['content-security-policy']).toContain("default-src 'self'");
    expect((await request(handler).get('/api/nope')).body.error.code).toBe('NOT_FOUND');
    const crossSite = await request(handler).post('/api/auth/login').set('Origin', 'https://evil.example').send({});
    expect(crossSite.status).toBe(403);
  });
});

describe('seed guards', () => {
  const prodEnv = { APP_ENV: 'production', ALLOW_PROD_SEED: 'true', DATABASE_URL: NEON, SEED_USER_PASSWORD: STRONG };

  it('seeds production only with every explicit opt-in', () => {
    expect(resolveSeedConfig(['--production'], prodEnv)).toMatchObject({ appEnv: 'production', url: NEON });
  });

  it.each([
    ['APP_ENV missing (would otherwise default to development)', { APP_ENV: undefined }, /requires APP_ENV=production/],
    ['APP_ENV=development', { APP_ENV: 'development' }, /requires APP_ENV=production/],
    ['ALLOW_PROD_SEED missing', { ALLOW_PROD_SEED: undefined }, /ALLOW_PROD_SEED=true/],
    ['a local database', { DATABASE_URL: LOCAL }, /local database/],
    ['a weak password', { SEED_USER_PASSWORD: 'short-pw' }, /at least 12 characters/],
    ['no password', { SEED_USER_PASSWORD: undefined }, /SEED_USER_PASSWORD is not set/],
    ['no database URL', { DATABASE_URL: undefined }, /DATABASE_URL is not set/],
  ])('refuses production seeding with %s', (_label, override, message) => {
    expect(() => resolveSeedConfig(['--production'], { ...prodEnv, ...override })).toThrow(message);
  });

  it('seeds development only against a local database', () => {
    const devEnv = { APP_ENV: 'development', DATABASE_URL: LOCAL, SEED_USER_PASSWORD: 'dev-password' };
    expect(resolveSeedConfig([], devEnv)).toMatchObject({ appEnv: 'development' });
    expect(() => resolveSeedConfig([], { ...devEnv, DATABASE_URL: NEON })).toThrow(/non-local database/);
  });

  it('refuses production or test settings without --production', () => {
    expect(() => resolveSeedConfig([], prodEnv)).toThrow(/use npm run db:seed:prod/);
    expect(() =>
      resolveSeedConfig([], { APP_ENV: 'test', DATABASE_URL: LOCAL, SEED_USER_PASSWORD: 'x' }),
    ).toThrow(/tests manage their own data/);
  });
});
