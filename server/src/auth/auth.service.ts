import { prisma } from '../db.js';
import { AppError } from '../lib/AppError.js';
import { hashPassword, verifyPassword } from './password.js';
import type { AuthUser } from './session.js';

const INVALID_CREDENTIALS = 'Incorrect email or password';

// Compared against when the email is unknown, so both failure paths take similar time.
const dummyHashPromise = hashPassword('draftspace-timing-equalizer');

export async function authenticate(email: string, password: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  const valid = await verifyPassword(password, user?.passwordHash ?? (await dummyHashPromise));
  if (!user || !valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS);
  }
  return { id: user.id, email: user.email, name: user.name };
}
