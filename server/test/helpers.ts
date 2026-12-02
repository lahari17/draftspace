import { hashPassword } from '../src/auth/password.js';
import { prisma } from '../src/db.js';
import { TEST_DATABASE_NAME, UnsafeTestDatabaseError } from './dbGuard.js';

/** Empties all tables. Re-verifies the connected database right before the destructive statement. */
export async function resetDatabase(): Promise<void> {
  const [row] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
  if (row?.db !== TEST_DATABASE_NAME) {
    throw new UnsafeTestDatabaseError(`connected to "${row?.db ?? 'unknown'}"`);
  }
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "DocumentShare", "Document", "Session", "User" RESTART IDENTITY CASCADE',
  );
}

export const TEST_PASSWORD = 'correct-horse-battery';
let cachedHash: string | undefined;

/** Creates a user with TEST_PASSWORD (hash computed once per worker to keep tests fast). */
export async function createUser(email: string, name = email.split('@')[0] ?? 'User') {
  cachedHash ??= await hashPassword(TEST_PASSWORD);
  return prisma.user.create({ data: { email: email.toLowerCase(), name, passwordHash: cachedHash } });
}

export { prisma };
