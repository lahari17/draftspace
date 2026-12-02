import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { authRouter } from './auth/auth.routes.js';
import { env } from './config/env.js';
import { prisma } from './db.js';
import { documentsRouter } from './documents/documents.routes.js';
import { importRouter } from './imports/import.routes.js';
import { notFound } from './lib/AppError.js';
import { errorHandler } from './middleware/errorHandler.js';
import { originCheck, requireJsonBody } from './middleware/requestGuards.js';

/** Location of the compiled React app (client/dist), relative to server/src or server/dist. */
const CLIENT_DIST = path.resolve(import.meta.dirname, '../../client/dist');

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.NODE_ENV === 'production') {
    // Render terminates TLS at its proxy; trust it so req.secure and req.ip are correct.
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // The editor (ProseMirror) sets inline style attributes.
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  const api = express.Router();
  api.use(originCheck(env.APP_ORIGIN));
  api.use(requireJsonBody);
  api.use(express.json({ limit: '2mb' }));
  api.use(cookieParser());

  api.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'ok' });
    } catch (err) {
      console.error('Health check: database unreachable', err);
      res.status(503).json({ status: 'degraded', database: 'unreachable' });
    }
  });

  api.use('/auth', authRouter());
  api.use('/documents/import', importRouter());
  api.use('/documents', documentsRouter());

  // Unknown API routes return JSON 404s rather than falling through to the SPA.
  api.use((_req, _res, next) => next(notFound('API route not found')));

  app.use('/api', api);

  // Serve the compiled frontend with an SPA fallback when a build exists.
  if (fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
