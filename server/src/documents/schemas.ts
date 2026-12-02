import { z } from 'zod';

export const DEFAULT_TITLE = 'Untitled document';
export const MAX_TITLE_LENGTH = 200;

export const titleSchema = z
  .string()
  .trim()
  .min(1, 'Title cannot be empty')
  .max(MAX_TITLE_LENGTH, `Title must be at most ${MAX_TITLE_LENGTH} characters`);

export const documentIdParams = z.object({
  // Anything that is not a UUID cannot exist, so it is treated as "not found" by the route.
  id: z.string(),
});

export const listQuery = z.object({
  scope: z.enum(['owned', 'shared']).default('owned'),
});

export const createDocumentBody = z.object({
  title: titleSchema.optional(),
});

export const updateDocumentBody = z
  .object({
    title: titleSchema.optional(),
    content: z.unknown().optional(),
    version: z.number().int().positive().optional(),
  })
  .refine((b) => b.title !== undefined || b.content !== undefined, {
    message: 'Provide a title and/or content to update',
  })
  .refine((b) => b.content === undefined || b.version !== undefined, {
    message: 'version is required when saving content',
    path: ['version'],
  });

export type UpdateDocumentBody = z.infer<typeof updateDocumentBody>;
