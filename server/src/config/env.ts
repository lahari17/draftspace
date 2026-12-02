import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const envName = z.enum(['development', 'test', 'production']);

/** A bare hostname as Vercel provides it (no scheme, path or port). */
const vercelHost = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i, 'must be a bare hostname')
  .optional();

/**
 * This deployment's own https origins, from Vercel's system environment variables (set by the
 * platform, not by requests):
 * - production: VERCEL_PROJECT_PRODUCTION_URL (the production domain) and VERCEL_URL (this
 *   deployment's unique *.vercel.app URL).
 * - preview: VERCEL_BRANCH_URL (the branch's stable preview URL) and VERCEL_URL. The production
 *   domain is deliberately not trusted by previews.
 */
function vercelOrigins(raw: {
  VERCEL_ENV?: string;
  VERCEL_URL?: string;
  VERCEL_BRANCH_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
}): string[] {
  const hosts =
    raw.VERCEL_ENV === 'production'
      ? [raw.VERCEL_PROJECT_PRODUCTION_URL, raw.VERCEL_URL]
      : raw.VERCEL_ENV === 'preview'
        ? [raw.VERCEL_BRANCH_URL, raw.VERCEL_URL]
        : [];
  return hosts.filter((h): h is string => !!h).map((h) => `https://${h.toLowerCase()}`);
}

/**
 * Origins allowed to make state-changing API requests (see originCheck). An explicit list, never
 * derived from the request's Host header (which DNS rebinding can make attacker-controlled).
 * - production: APP_ORIGIN (the public URL) plus, on Vercel, this deployment's own URLs.
 * - development/test: APP_ORIGIN (the Vite dev server, which proxies /api) plus this server's
 *   own local origin, so the compiled app served by Express (http://localhost:PORT) also works.
 */
function allowedOrigins(
  nodeEnv: z.infer<typeof envName>,
  appOrigin: string,
  port: number,
  platformOrigins: string[],
): string[] {
  if (nodeEnv === 'production') return [...new Set([appOrigin, ...platformOrigins])];
  return [...new Set([appOrigin, `http://localhost:${port}`, `http://127.0.0.1:${port}`])];
}

const envSchema = z
  .object({
    NODE_ENV: envName.default('development'),
    /** Which database environment this process targets. Defaults to NODE_ENV. */
    APP_ENV: envName.optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    /** Public origin of the app; used for Origin checks on mutating requests. */
    APP_ORIGIN: z.url().optional(),
    /** Set automatically by Vercel (system environment variables). */
    VERCEL_ENV: z.enum(['production', 'preview', 'development']).optional(),
    VERCEL_URL: vercelHost,
    VERCEL_BRANCH_URL: vercelHost,
    VERCEL_PROJECT_PRODUCTION_URL: vercelHost,
    /** Runtime database connection (Neon: the pooled connection string). */
    DATABASE_URL: z
      .string({ error: 'DATABASE_URL is required' })
      .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgresql:// connection string'),
  })
  .transform((raw) => {
    const production = raw.NODE_ENV === 'production';
    const platformOrigins = production ? vercelOrigins(raw) : [];
    // An explicit APP_ORIGIN wins (e.g. a custom domain). In production without it, the platform's
    // own public URL is used: the production domain, or a preview's branch URL.
    const configured = raw.APP_ORIGIN ?? (production ? platformOrigins[0] : undefined);
    // Normalized (scheme://host[:port], no path or trailing slash) to match browser Origin headers.
    const appOrigin = new URL(configured ?? 'http://localhost:5173').origin;
    return {
      ...raw,
      APP_ENV: raw.APP_ENV ?? raw.NODE_ENV,
      APP_ORIGIN: appOrigin,
      APP_ORIGIN_SET: configured !== undefined,
      ALLOWED_ORIGINS: allowedOrigins(raw.NODE_ENV, appOrigin, raw.PORT, platformOrigins),
    };
  })
  .superRefine((cfg, ctx) => {
    if (cfg.NODE_ENV === 'production' && !cfg.APP_ORIGIN_SET) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message:
          'APP_ORIGIN is required in production (on Vercel the deployment URL is used automatically)',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parse and validate configuration from an environment-like object. Throws on invalid config. */
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return result.data;
}

// Load server/.env for local development. Tests load .env.test explicitly instead, and
// production supplies real environment variables (dotenv never overrides existing ones).
if (process.env.NODE_ENV !== 'test') {
  loadDotenv({ path: path.resolve(import.meta.dirname, '../../.env'), quiet: true });
}

export const env: Env = loadEnv(process.env);
