import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet, { type HelmetOptions } from 'helmet';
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

/**
 * Security headers (helmet) for every response Express sends. On Vercel the static client is
 * served by the CDN instead, with the same headers from vercel.json; a test keeps them identical.
 */
export function helmetOptions(isProduction: boolean): HelmetOptions {
  return {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        // No 'unsafe-inline': all CSS ships in the built stylesheet (Tiptap's injected <style> is
        // disabled), and ProseMirror only sets styles through the CSSOM, which CSP permits.
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(isProduction && { upgradeInsecureRequests: [] }),
      },
    },
  };
}

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (env.NODE_ENV === 'production') {
    // The platform proxy (Vercel's edge) terminates TLS and sets
    // X-Forwarded-For to the real client IP; trust exactly that one hop so req.secure and req.ip
    // are correct and client-supplied X-Forwarded-For entries cannot spoof the rate-limit key.
    app.set('trust proxy', 1);
  }

  app.use(helmet(helmetOptions(env.NODE_ENV === 'production')));

  const api = express.Router();
  // API responses contain private document data: never store them in browser or proxy caches.
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(originCheck(env.ALLOWED_ORIGINS));
  api.use(requireJsonBody({ multipartPaths: ['/documents/import'] }));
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

  // Serve the compiled frontend with an SPA fallback when a build exists (the compiled server,
  // `npm run start:prod`). On Vercel the CDN serves client/dist and only /api/* reaches this app,
  // so this block is never used there.
  if (fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(CLIENT_DIST, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
