import { describe, expect, it } from 'vitest';
import { MIN_PROD_PASSWORD_LENGTH, resolveSeedConfig } from '../prisma/seed.js';
import { loadEnv } from '../src/config/env.js';

const LOCAL = 'postgresql://u:p@localhost:5432/draftspace_dev';
const NEON = 'postgresql://u:p@ep-example-123.us-east-2.aws.neon.tech/draftspace_prod?sslmode=require';
const STRONG = 'x'.repeat(MIN_PROD_PASSWORD_LENGTH);

describe('production APP_ORIGIN', () => {
  it('falls back to Render’s RENDER_EXTERNAL_URL when APP_ORIGIN is not set', () => {
    const cfg = loadEnv({ NODE_ENV: 'production', DATABASE_URL: NEON, RENDER_EXTERNAL_URL: 'https://draftspace.onrender.com' });
    expect(cfg.APP_ORIGIN).toBe('https://draftspace.onrender.com');
    expect(cfg.ALLOWED_ORIGINS).toEqual(['https://draftspace.onrender.com']);
  });

  it('prefers an explicit APP_ORIGIN (e.g. a custom domain)', () => {
    const cfg = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: NEON,
      APP_ORIGIN: 'https://docs.example.com',
      RENDER_EXTERNAL_URL: 'https://draftspace.onrender.com',
    });
    expect(cfg.ALLOWED_ORIGINS).toEqual(['https://docs.example.com']);
  });

  it('still fails fast in production when neither is set', () => {
    expect(() => loadEnv({ NODE_ENV: 'production', DATABASE_URL: NEON })).toThrow(/APP_ORIGIN is required/);
  });

  it('ignores RENDER_EXTERNAL_URL outside production', () => {
    const cfg = loadEnv({ NODE_ENV: 'development', DATABASE_URL: LOCAL, RENDER_EXTERNAL_URL: 'https://x.onrender.com' });
    expect(cfg.APP_ORIGIN).toBe('http://localhost:5173');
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
