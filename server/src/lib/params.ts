import type { Request } from 'express';
import { notFound } from './AppError.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates an id route parameter; malformed ids cannot exist, so they are a 404 rather than a 400. */
export function parseUuid(value: unknown, notFoundMessage: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw notFound(notFoundMessage);
  return value;
}

/** The :id parameter of /api/documents/:id routes (including nested routers with mergeParams). */
export function parseDocumentId(req: Request): string {
  return parseUuid((req.params as Record<string, unknown>).id, 'Document not found');
}
