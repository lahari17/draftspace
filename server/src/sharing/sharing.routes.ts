import { Router } from 'express';
import { z } from 'zod';
import { parseDocumentId, parseUuid } from '../lib/params.js';
import { currentUser, requireAuth } from '../middleware/requireAuth.js';
import * as sharing from './sharing.service.js';

const shareBody = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
  role: z.enum(['viewer', 'editor'], { error: 'Role must be "viewer" or "editor"' }),
});

/** Mounted at /api/documents/:id/shares */
export function sharingRouter() {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    res.json({ shares: await sharing.listShares(currentUser(req).id, parseDocumentId(req)) });
  });

  router.put('/', async (req, res) => {
    const documentId = parseDocumentId(req);
    const { email, role } = shareBody.parse(req.body ?? {});
    const { share, created } = await sharing.shareDocument(currentUser(req).id, documentId, email, role);
    res.status(created ? 201 : 200).json({ share });
  });

  router.delete('/:userId', async (req, res) => {
    const documentId = parseDocumentId(req);
    const userId = parseUuid(req.params.userId, 'That person does not have access to this document');
    await sharing.removeShare(currentUser(req).id, documentId, userId);
    res.status(204).end();
  });

  return router;
}
