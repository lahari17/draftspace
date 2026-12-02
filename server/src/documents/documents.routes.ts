import { Router, type Request } from 'express';
import { notFound } from '../lib/AppError.js';
import { currentUser, requireAuth } from '../middleware/requireAuth.js';
import * as documents from './documents.service.js';
import { createDocumentBody, documentIdParams, listQuery, updateDocumentBody } from './schemas.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The :id route parameter; malformed ids cannot exist, so they are a 404 rather than a 400. */
function documentId(req: Request): string {
  const { id } = documentIdParams.parse(req.params);
  if (!UUID.test(id)) throw notFound('Document not found');
  return id;
}

export function documentsRouter() {
  const router = Router();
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
