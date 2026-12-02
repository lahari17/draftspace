import { Router } from 'express';
import { parseDocumentId as documentId } from '../lib/params.js';
import { currentUser, requireAuth } from '../middleware/requireAuth.js';
import { sharingRouter } from '../sharing/sharing.routes.js';
import * as documents from './documents.service.js';
import { createDocumentBody, listQuery, updateDocumentBody } from './schemas.js';

export function documentsRouter() {
  const router = Router();
  router.use('/:id/shares', sharingRouter());
  router.use(requireAuth);

  router.get('/', async (req, res) => {
    const { scope } = listQuery.parse(req.query);
    res.json({ documents: await documents.listDocuments(currentUser(req).id, scope) });
  });

  router.post('/', async (req, res) => {
    const { title } = createDocumentBody.parse(req.body ?? {});
    res.status(201).json({ document: await documents.createDocument(currentUser(req).id, title) });
  });

  router.get('/:id', async (req, res) => {
    res.json({ document: await documents.getDocument(currentUser(req).id, documentId(req)) });
  });

  router.patch('/:id', async (req, res) => {
    const id = documentId(req);
    const body = updateDocumentBody.parse(req.body ?? {});
    res.json({ document: await documents.updateDocument(currentUser(req).id, id, body) });
  });

  router.delete('/:id', async (req, res) => {
    await documents.deleteDocument(currentUser(req).id, documentId(req));
    res.status(204).end();
  });

  return router;
}
