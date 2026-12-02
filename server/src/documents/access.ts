import { prisma } from '../db.js';
import { forbidden, notFound } from '../lib/AppError.js';

export type DocumentRole = 'owner' | 'editor' | 'viewer';

const RANK: Record<DocumentRole, number> = { viewer: 1, editor: 2, owner: 3 };

/**
 * The caller's role on a document, or null when they have no access (or it does not exist).
 * This is the single place document authorization is decided.
 */
export async function getDocumentRole(userId: string, documentId: string): Promise<DocumentRole | null> {
  const doc = await prisma.document.findUnique({
    where: { id: documentId },
    select: { ownerId: true, shares: { where: { userId }, select: { role: true } } },
  });
  if (!doc) return null;
  if (doc.ownerId === userId) return 'owner';
  const share = doc.shares[0];
  if (!share) return null;
  return share.role === 'EDITOR' ? 'editor' : 'viewer';
}

/**
 * Resolves the caller's role and enforces a minimum. No access => 404 (does not reveal that the
 * document exists); access with an insufficient role => 403.
 */
export async function requireDocumentRole(
  userId: string,
  documentId: string,
  minimum: DocumentRole,
): Promise<DocumentRole> {
  const role = await getDocumentRole(userId, documentId);
  if (!role) throw notFound('Document not found');
  if (RANK[role] < RANK[minimum]) {
    throw forbidden(
      minimum === 'owner'
        ? 'Only the document owner can do that'
        : 'You have view-only access to this document',
    );
  }
  return role;
}
