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

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // Migrations use the direct (non-pooled) connection. Optional so `prisma generate` works without a DB.
  datasource: { url: process.env.DIRECT_URL },
});
