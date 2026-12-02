import { getSchema } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { createEditorExtensions, schemaExtensions } from './extensions';

// The same lists are pinned in server/test/documents.test.ts. If this test changes, update the
// server's editor schema (server/src/documents/editorSchema.ts) to match, or saves will be rejected.
const NODES = [
  'blockquote',
  'bulletList',
  'codeBlock',
  'doc',
  'hardBreak',
  'heading',
  'horizontalRule',
  'listItem',
  'orderedList',
  'paragraph',
  'text',
];
const MARKS = ['bold', 'code', 'italic', 'strike', 'underline'];

describe('editor schema', () => {
  it('matches the server schema', () => {
    const schema = getSchema(schemaExtensions);
    expect(Object.keys(schema.nodes).sort()).toEqual([...NODES].sort());
    expect(Object.keys(schema.marks).sort()).toEqual(MARKS);
  });

  it('UI-only extensions do not change the schema', () => {
    const full = getSchema(createEditorExtensions());
    expect(Object.keys(full.nodes).sort()).toEqual([...NODES].sort());
    expect(Object.keys(full.marks).sort()).toEqual(MARKS);
  });
});
