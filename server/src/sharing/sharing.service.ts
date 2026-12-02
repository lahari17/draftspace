import { prisma } from '../db.js';
import { AppError, forbidden, notFound } from '../lib/AppError.js';
import { getDocumentRole, requireDocumentRole } from '../documents/access.js';

export type ShareRoleName = 'viewer' | 'editor';

export interface ShareDto {
  user: { id: string; name: string; email: string };
  role: ShareRoleName;
  createdAt: Date;
}

const toApiRole = (role: 'VIEWER' | 'EDITOR'): ShareRoleName => (role === 'EDITOR' ? 'editor' : 'viewer');
const toDbRole = (role: ShareRoleName) => (role === 'editor' ? 'EDITOR' : 'VIEWER') as 'VIEWER' | 'EDITOR';

const userSelect = { select: { id: true, name: true, email: true } } as const;

/** People a document is shared with (owner only), oldest first. */
export async function listShares(callerId: string, documentId: string): Promise<ShareDto[]> {
  await requireDocumentRole(callerId, documentId, 'owner');
  const shares = await prisma.documentShare.findMany({
    where: { documentId },
    orderBy: { createdAt: 'asc' },
    include: { user: userSelect },
  });
  return shares.map((s) => ({ user: s.user, role: toApiRole(s.role), createdAt: s.createdAt }));
}

/**
 * Grants (or changes) a user's access by email. Owner only. Returns whether a new share was created.
 */
export async function shareDocument(
  callerId: string,
  documentId: string,
  email: string,
  role: ShareRoleName,
): Promise<{ share: ShareDto; created: boolean }> {
  await requireDocumentRole(callerId, documentId, 'owner');

  const target = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, ...userSelect });
  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'No DraftSpace account uses that email address.', {
      field: 'email',
    });
  }
  if (target.id === callerId) {
    throw new AppError(400, 'CANNOT_SHARE_WITH_SELF', 'You already own this document.', { field: 'email' });
  }

  const key = { documentId_userId: { documentId, userId: target.id } };
  const existing = await prisma.documentShare.findUnique({ where: key, select: { createdAt: true } });
  const share = await prisma.documentShare.upsert({
    where: key,
    update: { role: toDbRole(role) },
    create: { documentId, userId: target.id, role: toDbRole(role) },
  });
  return { share: { user: target, role: toApiRole(share.role), createdAt: share.createdAt }, created: !existing };
}

/**
 * Revokes a user's access. The owner may remove anyone; any collaborator may remove themselves
 * ("leave" a shared document). Callers without access get 404.
 */
export async function removeShare(callerId: string, documentId: string, targetUserId: string): Promise<void> {
  const role = await getDocumentRole(callerId, documentId);
  if (!role) throw notFound('Document not found');
  if (role !== 'owner' && targetUserId !== callerId) throw forbidden('Only the document owner can remove people');

  const { count } = await prisma.documentShare.deleteMany({ where: { documentId, userId: targetUserId } });
  if (count === 0) throw notFound('That person does not have access to this document');
}
