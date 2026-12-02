import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_USERS, WELCOME_CONTENT, WELCOME_TITLE, seedDatabase } from '../prisma/seed.js';
import { createUser, prisma, resetDatabase } from './helpers.js';

beforeEach(resetDatabase);

describe('database', () => {
  it('is connected to the test database', async () => {
    const [row] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(row?.db).toBe('draftspace_test');
  });

  it('round-trips rich-text JSON content exactly', async () => {
    const owner = await createUser('owner@example.com');
    const doc = await prisma.document.create({
      data: { title: 'Formatting', content: WELCOME_CONTENT, ownerId: owner.id },
    });
    const reloaded = await prisma.document.findUniqueOrThrow({ where: { id: doc.id } });
    expect(reloaded.content).toEqual(WELCOME_CONTENT);
    expect(reloaded.version).toBe(1);
  });

  it('enforces unique emails and one share per user per document', async () => {
    const owner = await createUser('owner@example.com');
    const other = await createUser('other@example.com');
    await expect(createUser('owner@example.com')).rejects.toThrow();

    const doc = await prisma.document.create({
      data: { title: 'Doc', content: { type: 'doc', content: [] }, ownerId: owner.id },
    });
    await prisma.documentShare.create({ data: { documentId: doc.id, userId: other.id, role: 'VIEWER' } });
    await expect(
      prisma.documentShare.create({ data: { documentId: doc.id, userId: other.id, role: 'EDITOR' } }),
    ).rejects.toThrow();
  });

  it('cascades deletes from documents to their shares', async () => {
    const owner = await createUser('owner@example.com');
    const other = await createUser('other@example.com');
    const doc = await prisma.document.create({
      data: { title: 'Doc', content: { type: 'doc', content: [] }, ownerId: owner.id },
    });
    await prisma.documentShare.create({ data: { documentId: doc.id, userId: other.id, role: 'EDITOR' } });

    await prisma.document.delete({ where: { id: doc.id } });
    expect(await prisma.documentShare.count()).toBe(0);
    expect(await prisma.user.count()).toBe(2);
  });
});

describe('seed', () => {
  it('is idempotent', async () => {
    const first = await seedDatabase(prisma, 'seed-password-123');
    const second = await seedDatabase(prisma, 'seed-password-123');

    expect(second.welcomeDocumentId).toBe(first.welcomeDocumentId);
    expect(await prisma.user.count()).toBe(DEMO_USERS.length);
    expect(await prisma.document.count({ where: { title: WELCOME_TITLE } })).toBe(1);

    const shares = await prisma.documentShare.findMany({ include: { user: true } });
    expect(shares.map((s) => [s.user.email, s.role]).sort()).toEqual([
      ['bob@draftspace.test', 'VIEWER'],
      ['carol@draftspace.test', 'EDITOR'],
    ]);
  });

  it('stores password hashes, never plain passwords', async () => {
    await seedDatabase(prisma, 'seed-password-123');
    const alice = await prisma.user.findUniqueOrThrow({ where: { email: 'alice@draftspace.test' } });
    expect(alice.passwordHash).not.toContain('seed-password-123');
    expect(alice.passwordHash).toMatch(/^\$2[aby]\$12\$/);
  });

  it('rejects short passwords', async () => {
    await expect(seedDatabase(prisma, 'short')).rejects.toThrow(/at least 8/);
  });
});
