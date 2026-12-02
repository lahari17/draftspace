# DraftSpace — Architecture

> Living document. Sections describe what is implemented; planned parts are marked **(planned)**.

## Overview

DraftSpace is a **modular monolith** deployed as a single service:

```
Browser (React SPA) ──same-origin──> Express server
                                      ├─ /api/*   JSON API
                                      └─ /*       static client build (SPA fallback to index.html)
                                           │
                                           ▼  Prisma (planned, M1)
                                      PostgreSQL — local (dev/test) · Neon (production)
```

Serving the API and the built client from one origin removes CORS configuration and cross-site
cookie concerns and leaves a single thing to deploy.

## Repository structure

npm workspaces with two packages, no build orchestrator:

- `client/` — React + Vite + Tailwind. In development Vite proxies `/api` to the API on port 3000, so
  the browser sees one origin in development as in production.
- `server/` — Express 5 + TypeScript (ESM, compiled with `tsc`).
  - `src/app.ts` builds the Express app (`createApp()`), used by both `src/index.ts` and tests.
  - `src/config/env.ts` validates environment variables with Zod at startup (fail fast).
  - `src/lib/AppError.ts` + `src/middleware/errorHandler.ts` provide consistent error responses.

## Error format

Every API error has the shape:

```json
{ "error": { "code": "NOT_FOUND", "message": "API route not found", "details": null } }
```

Handled centrally: `AppError` (expected errors with a status and code), `ZodError` → 400 `VALIDATION`,
malformed JSON → 400 `BAD_JSON`, oversize body → 413, anything else → 500 with a generic message
(details are logged server-side only). Unknown `/api` routes return a JSON 404 rather than the SPA.

## Security baseline

- `helmet` with a restrictive Content-Security-Policy (`default-src 'self'`, no framing, no plugins;
  inline styles allowed for the editor).
- `x-powered-by` disabled; `trust proxy` enabled in production (Render terminates TLS).
- JSON body limit of 2 MB.
- Configuration and secrets only via environment variables; `.env` files are gitignored.

## Planned components

Database schema and environments (M1), session authentication (M2), documents and the editor (M3),
sharing (M4), file import (M5), and deployment (M7) are described in the implementation plan and will
be documented here as they are implemented.
