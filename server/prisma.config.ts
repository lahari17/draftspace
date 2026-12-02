import { config as loadDotenv } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Prisma 7 does not load .env files itself. Load server/.env for local development; variables
// already present in the environment (production, tests) always take precedence.
loadDotenv({ path: '.env', quiet: true });

// Safety net: commands that can drop data are only allowed against a local development database.
const args = process.argv.slice(2);
const isDestructive =
  args.includes('migrate') && (args.includes('dev') || args.includes('reset'));
if (isDestructive) {
  const url = process.env.DIRECT_URL;
  const host = url ? new URL(url).hostname : '';
  if (process.env.APP_ENV !== 'development' || !['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error(
      `Refusing to run "prisma ${args.join(' ')}": it may reset data and is only allowed with ` +
        `APP_ENV=development against a localhost database. Use "prisma migrate deploy" elsewhere.`,
    );
  }
}

// Safety net for `prisma migrate deploy` (also run by every Vercel build):
// - Migrations must use Neon's direct connection: the pooler (PgBouncer, host contains "-pooler")
//   does not reliably hold the advisory lock Prisma uses to serialize concurrent deploys.
// - On Vercel builds, require explicit production settings and a non-local database, so a
//   misconfigured project fails the build instead of migrating an unexpected database.
if (args.includes('migrate') && args.includes('deploy')) {
  const url = process.env.DIRECT_URL;
  const host = url ? new URL(url).hostname : '';
  if (host.includes('-pooler')) {
    throw new Error('Refusing to migrate through a connection pooler: set DIRECT_URL to the direct (non-pooled) connection string.');
  }
  if (process.env.VERCEL) {
    if (!url) throw new Error('DIRECT_URL is not set for this Vercel environment; migrations cannot run.');
    if (process.env.APP_ENV !== 'production' || ['localhost', '127.0.0.1', '::1'].includes(host)) {
      throw new Error('Vercel builds migrate only with APP_ENV=production and a non-local DIRECT_URL.');
    }
  }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // Migrations use the direct (non-pooled) connection. Optional so `prisma generate` works without a DB.
  datasource: { url: process.env.DIRECT_URL },
});
