import { getSchema } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { AppError } from '../lib/AppError.js';

/**
 * The editor extension set. MUST stay in sync with client/src/editor/extensions.ts
 * (test/documents.test.ts pins the resulting node and mark names).
 */
export const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: false, // not offered in the UI; keeps the stored-content surface small
  }),
];

export const editorSchema = getSchema(editorExtensions);

/** Content for a brand-new document: a single empty paragraph. */
export const EMPTY_DOCUMENT = { type: 'doc', content: [{ type: 'paragraph' }] } as const;

export const MAX_CONTENT_BYTES = 1_000_000;

/**
 * Throws 400 INVALID_CONTENT unless `content` is a valid document for the editor schema
 * (known node/mark types, valid nesting and attributes). Returns the normalized JSON.
 */
export function validateDocumentContent(content: unknown): Record<string, unknown> {
  const size = Buffer.byteLength(JSON.stringify(content) ?? '', 'utf8');
  if (size > MAX_CONTENT_BYTES) {
    throw new AppError(413, 'CONTENT_TOO_LARGE', 'This document is too large to save (limit 1 MB).');
  }
  try {
    const node = ProseMirrorNode.fromJSON(editorSchema, content);
    if (node.type.name !== 'doc') throw new Error('Top-level node must be "doc"');
    node.check();
    return node.toJSON() as Record<string, unknown>;
  } catch (err) {
    throw new AppError(400, 'INVALID_CONTENT', 'Document content is not valid.', {
      reason: err instanceof Error ? err.message : String(err),
    });
  }
}
