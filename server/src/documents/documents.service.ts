import { prisma } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AppError, notFound } from '../lib/AppError.js';
import { requireDocumentRole, type DocumentRole } from './access.js';
import { EMPTY_DOCUMENT, validateDocumentContent } from './editorSchema.js';
import { DEFAULT_TITLE, type UpdateDocumentBody } from './schemas.js';

const ownerSelect = { select: { id: true, name: true, email: true } } as const;
const summarySelect = {
  id: true,
  title: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { shares: true } },
} as const;

export interface DocumentSummary {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  owner: { id: string; name: string; email: string };
  myRole: DocumentRole;
  /** Number of people (besides the owner) with access. */
  shareCount: number;
}

export interface DocumentDetail extends Omit<DocumentSummary, 'shareCount'> {
  content: unknown;
  version: number;
}

/** Owned documents, or documents shared with the user. Never includes content. */
export async function listDocuments(userId: string, scope: 'owned' | 'shared'): Promise<DocumentSummary[]> {
  if (scope === 'owned') {
    const docs = await prisma.document.findMany({
      where: { ownerId: userId },
      orderBy: { updatedAt: 'desc' },
      select: { ...summarySelect, owner: ownerSelect },
    });
    return docs.map(({ _count, ...d }) => ({ ...d, myRole: 'owner' as const, shareCount: _count.shares }));
  }

  const docs = await prisma.document.findMany({
    where: { shares: { some: { userId } } },
    orderBy: { updatedAt: 'desc' },
    select: {
      ...summarySelect,
      owner: ownerSelect,
      shares: { where: { userId }, select: { role: true } },
    },
  });
  return docs.map(({ shares, _count, ...d }) => ({
    ...d,
    myRole: shares[0]?.role === 'EDITOR' ? ('editor' as const) : ('viewer' as const),
    shareCount: _count.shares,
  }));
}

export async function createDocument(userId: string, title?: string): Promise<DocumentDetail> {
  const doc = await prisma.document.create({
    data: { title: title ?? DEFAULT_TITLE, content: EMPTY_DOCUMENT, ownerId: userId },
    include: { owner: ownerSelect },
  });
  return toDetail(doc, 'owner');
}

/** Creates a document with existing content (e.g. an import). Content is validated and normalized. */
export async function createDocumentWithContent(userId: string, title: string, content: unknown): Promise<DocumentDetail> {
  const normalized = validateDocumentContent(content) as Prisma.InputJsonValue;
  const doc = await prisma.document.create({
    data: { title, content: normalized, ownerId: userId },
    include: { owner: ownerSelect },
  });
  return toDetail(doc, 'owner');
}

export async function getDocument(userId: string, documentId: string): Promise<DocumentDetail> {
  const role = await requireDocumentRole(userId, documentId, 'viewer');
  const doc = await prisma.document.findUnique({ where: { id: documentId }, include: { owner: ownerSelect } });
  if (!doc) throw notFound('Document not found');
  return toDetail(doc, role);
}

/**
 * Renames and/or saves content. Content saves use optimistic concurrency: the update only applies
 * if the stored version still equals the client's version, otherwise 409 VERSION_CONFLICT.
 */
export async function updateDocument(userId: string, documentId: string, body: UpdateDocumentBody) {
  const role = await requireDocumentRole(userId, documentId, 'editor');

  if (body.content === undefined) {
    const doc = await prisma.document.update({
      where: { id: documentId },
      data: { title: body.title },
      select: { id: true, title: true, version: true, updatedAt: true },
    });
    return { ...doc, myRole: role };
  }

  const content = validateDocumentContent(body.content) as Prisma.InputJsonValue;
  const result = await prisma.document.updateMany({
    where: { id: documentId, version: body.version },
    data: { content, version: { increment: 1 }, ...(body.title !== undefined && { title: body.title }) },
  });
  if (result.count === 0) {
    const current = await prisma.document.findUnique({ where: { id: documentId }, select: { version: true } });
    if (!current) throw notFound('Document not found');
    throw new AppError(
      409,
      'VERSION_CONFLICT',
      'This document was changed elsewhere. Reload to get the latest version.',
      { currentVersion: current.version },
    );
  }
  const doc = await prisma.document.findUniqueOrThrow({
    where: { id: documentId },
    select: { id: true, title: true, version: true, updatedAt: true },
  });
  return { ...doc, myRole: role };
}

export async function deleteDocument(userId: string, documentId: string): Promise<void> {
  await requireDocumentRole(userId, documentId, 'owner');
  await prisma.document.delete({ where: { id: documentId } });
}

function toDetail(
  doc: {
    id: string;
    title: string;
    content: unknown;
    version: number;
    createdAt: Date;
    updatedAt: Date;
    owner: { id: string; name: string; email: string };
  },
  myRole: DocumentRole,
): DocumentDetail {
  const { id, title, content, version, createdAt, updatedAt, owner } = doc;
  return { id, title, content, version, createdAt, updatedAt, owner, myRole };
}
