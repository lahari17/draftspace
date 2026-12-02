/**
 * Idempotent seed: demo users plus one shared welcome document.
 *
 *   npm run db:seed          (development; reads server/.env; localhost databases only)
 *   npm run db:seed:prod     (production; never reads server/.env; see resolveSeedConfig)
 *
 * Re-running is safe: users are upserted (password re-applied), the welcome document is only
 * created if missing, and shares are upserted.
 */
import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { config as loadDotenv } from 'dotenv';
import { hashPassword } from '../src/auth/password.js';
import { validateDocumentContent } from '../src/documents/editorSchema.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

export const DEMO_USERS = [
  { email: 'alice@draftspace.test', name: 'Alice Johnson' },
  { email: 'bob@draftspace.test', name: 'Bob Smith' },
  { email: 'carol@draftspace.test', name: 'Carol Davis' },
] as const;

export const WELCOME_TITLE = 'Welcome to DraftSpace';

const text = (value: string, marks?: { type: string }[]) => ({ type: 'text', text: value, ...(marks && { marks }) });
const paragraph = (...content: object[]) => ({ type: 'paragraph', content });
const listItem = (value: string) => ({ type: 'listItem', content: [paragraph(text(value))] });

export const WELCOME_CONTENT = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [text(WELCOME_TITLE)] },
    paragraph(
      text('DraftSpace supports '),
      text('bold', [{ type: 'bold' }]),
      text(', '),
      text('italic', [{ type: 'italic' }]),
      text(' and '),
      text('underlined', [{ type: 'underline' }]),
      text(' text.'),
    ),
    { type: 'heading', attrs: { level: 2 }, content: [text('Getting started')] },
    {
      type: 'bulletList',
      content: [listItem('Create a document from the dashboard'), listItem('Upload a .txt, .md or .docx file')],
    },
    {
      type: 'orderedList',
      attrs: { start: 1 },
      content: [listItem('Open the Share dialog'), listItem('Invite a teammate as a viewer or editor')],
    },
  ],
};

export async function seedDatabase(prisma: PrismaClient, password: string) {
  if (password.length < 8) throw new Error('SEED_USER_PASSWORD must be at least 8 characters');
  const passwordHash = await hashPassword(password);

  const users = [];
  for (const u of DEMO_USERS) {
    users.push(
      await prisma.user.upsert({
        where: { email: u.email },
        update: { name: u.name, passwordHash },
        create: { email: u.email, name: u.name, passwordHash },
      }),
    );
  }
  const [alice, bob, carol] = users as [(typeof users)[0], (typeof users)[0], (typeof users)[0]];

  let welcome = await prisma.document.findFirst({ where: { ownerId: alice.id, title: WELCOME_TITLE } });
  welcome ??= await prisma.document.create({
    // Stored in the editor schema's canonical form, like any document saved through the API.
    data: { title: WELCOME_TITLE, content: validateDocumentContent(WELCOME_CONTENT) as object, ownerId: alice.id },
  });

  for (const [user, role] of [
    [bob, 'VIEWER'],
    [carol, 'EDITOR'],
  ] as const) {
    await prisma.documentShare.upsert({
      where: { documentId_userId: { documentId: welcome.id, userId: user.id } },
      update: { role },
      create: { documentId: welcome.id, userId: user.id, role },
    });
  }

  return { users: users.length, welcomeDocumentId: welcome.id };
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export const MIN_PROD_PASSWORD_LENGTH = 12;

export interface SeedConfig {
  appEnv: 'development' | 'production';
  url: string;
  password: string;
}

/**
 * Decides whether and where to seed. Pure (no I/O) so the guards can be unit-tested.
 *
 * - `--production` (npm run db:seed:prod): server/.env is NOT read, so every value must be set
 *   explicitly in the shell; nothing can silently fall back to development settings. Requires
 *   APP_ENV=production, ALLOW_PROD_SEED=true, a non-local DATABASE_URL and a strong password.
 * - otherwise (npm run db:seed): development only, and only against a localhost database.
 */
export function resolveSeedConfig(args: readonly string[], env: NodeJS.ProcessEnv): SeedConfig {
  const production = args.includes('--production');
  const url = env.DATABASE_URL;
  const password = env.SEED_USER_PASSWORD;
  const appEnv = env.APP_ENV ?? env.NODE_ENV ?? 'development';
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!password) throw new Error('SEED_USER_PASSWORD is not set');
  const host = new URL(url).hostname;

  if (production) {
    if (env.APP_ENV !== 'production') throw new Error('Refusing to seed: --production requires APP_ENV=production.');
    if (env.ALLOW_PROD_SEED !== 'true') throw new Error('Refusing to seed production without ALLOW_PROD_SEED=true.');
    if (LOCAL_HOSTS.has(host)) throw new Error('Refusing to seed: --production points at a local database.');
    if (password.length < MIN_PROD_PASSWORD_LENGTH) {
      throw new Error(`SEED_USER_PASSWORD must be at least ${MIN_PROD_PASSWORD_LENGTH} characters for production.`);
    }
    return { appEnv: 'production', url, password };
  }

  if (appEnv === 'test') throw new Error('Refusing to seed: tests manage their own data.');
  if (appEnv === 'production') throw new Error('Refusing to seed production this way: use npm run db:seed:prod.');
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to seed a non-local database (${host}) as development: use npm run db:seed:prod.`);
  }
  return { appEnv: 'development', url, password };
}

async function main() {
  const args = process.argv.slice(2);
  // Development reads server/.env (never overriding variables already set). Production never does.
  if (!args.includes('--production')) loadDotenv({ path: '.env', quiet: true });
  const { appEnv, url, password } = resolveSeedConfig(args, process.env);

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const result = await seedDatabase(prisma, password);
    console.log(
      `Seeded ${result.users} users and the welcome document on database "${new URL(url).pathname.slice(1)}" (${appEnv}).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
