import { CharacterCount, Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';

/**
 * Extensions that define the document schema. MUST stay in sync with
 * server/src/documents/editorSchema.ts — the server rejects content outside this schema.
 */
export const schemaExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: false,
  }),
];

/** Full editor setup: the schema plus UI-only extensions that do not affect stored content. */
export function createEditorExtensions() {
  return [
    ...schemaExtensions,
    Placeholder.configure({ placeholder: 'Start writing…' }),
    CharacterCount,
  ];
}
