import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { createDocumentWithContent } from '../documents/documents.service.js';
import { editorSchema } from '../documents/editorSchema.js';
import { DEFAULT_TITLE, MAX_TITLE_LENGTH } from '../documents/schemas.js';
import { AppError } from '../lib/AppError.js';
import { currentUser, requireAuth } from '../middleware/requireAuth.js';
import { convertUpload } from './converters.js';
import { MAX_UPLOAD_BYTES, detectFormat } from './fileValidation.js';

export const IMPORT_LIMIT = 30;
export const IMPORT_WINDOW_MS = 15 * 60 * 1000;

const upload = multer({
  storage: multer.memoryStorage(), // files are converted in memory and never written to disk
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 2, fieldSize: 1024, parts: 3 },
});

/** Runs multer and maps its errors to API errors. */
const receiveFile: RequestHandler = (req, res, next) => {
  if (!req.is('multipart/form-data')) {
    return next(new AppError(400, 'NO_FILE', 'Choose a file to upload.'));
  }
  upload.single('file')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError(413, 'FILE_TOO_LARGE', 'This file is larger than the 5 MB upload limit.'));
      }
      return next(new AppError(400, 'BAD_UPLOAD', 'Upload exactly one file in the "file" field.'));
    }
    next(new AppError(400, 'BAD_UPLOAD', 'The upload could not be read. Please try again.'));
  });
};

/** Title from the optional "title" field, else the file name without its extension. */
function titleFor(fieldTitle: unknown, filename: string): string {
  const fromField = typeof fieldTitle === 'string' ? fieldTitle.trim() : '';
  const fromName = filename.replace(/\.[^.]+$/, '').trim();
  return (fromField || fromName || DEFAULT_TITLE).slice(0, MAX_TITLE_LENGTH);
}

/** Mounted at /api/documents/import */
export function importRouter() {
  const router = Router();

  // Conversion is CPU- and memory-heavy (decompression, parsing), so each user gets a budget.
  const importLimiter = rateLimit({
    windowMs: IMPORT_WINDOW_MS,
    limit: IMPORT_LIMIT,
    keyGenerator: (req) => currentUser(req).id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'TOO_MANY_IMPORTS', 'You have imported a lot of files recently. Please wait a few minutes and try again.')),
  });

  router.post('/', requireAuth, importLimiter, receiveFile, async (req, res) => {
    const file = req.file;
    if (!file) throw new AppError(400, 'NO_FILE', 'Choose a file to upload.');

    const format = detectFormat(file.originalname, file.mimetype);
    if (file.size === 0) throw new AppError(422, 'EMPTY_FILE', 'This file is empty.');

    const { content, notes } = await convertUpload(format, file.buffer);
    if (ProseMirrorNode.fromJSON(editorSchema, content).textContent.trim() === '') {
      throw new AppError(422, 'EMPTY_DOCUMENT', 'This file does not contain any text to import.');
    }

    const document = await createDocumentWithContent(
      currentUser(req).id,
      titleFor((req.body as Record<string, unknown> | undefined)?.title, file.originalname),
      content,
    );
    res.status(201).json({ document, notes });
  });

  return router;
}
