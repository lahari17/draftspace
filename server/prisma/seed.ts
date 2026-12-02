/**
 * Idempotent seed: demo users plus one shared welcome document.
 *
 *   npm run db:seed          (development; reads server/.env)
 *   npm run db:seed:prod     (production; requires APP_ENV=production and ALLOW_PROD_SEED=true)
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

async function main() {
  loadDotenv({ path: '.env', quiet: true }); // never overrides variables already set

  const appEnv = process.env.APP_ENV ?? process.env.NODE_ENV ?? 'development';
  if (appEnv === 'test') throw new Error('Refusing to seed: tests manage their own data.');
  if (appEnv === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to seed production without ALLOW_PROD_SEED=true.');
  }
  const url = process.env.DATABASE_URL;
  const password = process.env.SEED_USER_PASSWORD;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!password) throw new Error('SEED_USER_PASSWORD is not set');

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
