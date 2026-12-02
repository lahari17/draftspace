# DraftSpace — Architecture

> Living document. Sections describe what is implemented; planned parts are marked **(planned)**.

## Overview

DraftSpace is a **modular monolith** deployed as a single service:

```
Browser (React SPA) ──same-origin──> Express server
                                      ├─ /api/*   JSON API
                                      └─ /*       static client build (SPA fallback to index.html)
                                           │
                                           ▼  Prisma 7 + @prisma/adapter-pg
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

## Data model

```
User 1───* Session              (DB-backed login sessions; only a SHA-256 of the token is stored)
User 1───* Document             (owner)
User *───* Document via DocumentShare(role: VIEWER | EDITOR)
```

| Table | Key columns | Notes |
|---|---|---|
| `User` | `id` uuid, `email` unique, `name`, `passwordHash` | Emails stored lowercase; bcrypt (cost 12) hashes |
| `Session` | `tokenHash` unique, `userId`, `expiresAt` | Cascade-deleted with the user |
| `Document` | `title` varchar(200), `content` jsonb, `version` int, `ownerId` | `content` is Tiptap/ProseMirror JSON; `version` supports optimistic concurrency; index on `(ownerId, updatedAt)` for the dashboard |
| `DocumentShare` | PK `(documentId, userId)`, `role` | One share per user per document; index on `userId` for "Shared with me"; cascade-deleted with the document or user |

Ownership is a column on `Document` rather than a share row, so every document has exactly one
owner and an owner can never be "unshared" from their own document.

## Database environments

The same code runs everywhere; only environment variables differ.

| Environment | Database | Credentials live in | Migrations |
|---|---|---|---|
| Development | local `draftspace_dev` (role `draftspace_dev_user`) | `server/.env` | `prisma migrate dev` (may reset; dev only) |
| Test | local `draftspace_test` (role `draftspace_test_user`) | `server/.env.test` | `prisma migrate deploy` in test global setup |
| Production | Neon `draftspace_prod` | Render environment only | `prisma migrate deploy` at service start |

- **Runtime vs. migration connections.** The app connects with `DATABASE_URL` through the `pg`
  driver adapter (`src/db.ts`); the Prisma CLI uses `DIRECT_URL` (`prisma.config.ts`). Locally both
  are the same; on Neon, `DATABASE_URL` is the pooled endpoint and `DIRECT_URL` the direct one,
  because migrations need a session-level connection.
- **Prisma 7 specifics.** Prisma 7 no longer reads `.env` files or holds the URL in
  `schema.prisma`; `prisma.config.ts` loads `server/.env` with dotenv (never overriding variables
  already set) and the client is generated into `src/generated/prisma` (gitignored, regenerated on
  `npm install` and `npm run build`).

### Protecting data from tests and tooling

Defense in depth, so a misconfiguration fails loudly instead of touching real data:

1. **Credentials:** separate roles per database, with `CONNECT` revoked from `PUBLIC`; the test role
   cannot open `draftspace_dev`. Production credentials exist only in Render.
2. **Test environment loading:** tests read only `server/.env.test` (with override, so stray shell
   variables cannot redirect them) and force `NODE_ENV=test`; the app's own `.env` loading is
   disabled under `NODE_ENV=test`.
3. **Startup guard** (`test/dbGuard.ts`): runs in global setup and in every worker before any
   query; requires `APP_ENV=test` and that both URLs target a localhost database named exactly
   `draftspace_test` (Neon or other remote hosts are rejected).
4. **Destructive-statement guard:** the table-truncation helper verifies `current_database()` right
   before truncating.
5. **Tooling guards:** `prisma.config.ts` refuses `migrate dev` / `migrate reset` unless
   `APP_ENV=development` on localhost; the seed refuses `APP_ENV=test`, and refuses production
   unless `ALLOW_PROD_SEED=true`.

## Planned components

Session authentication (M2), documents and the editor (M3), sharing (M4), file import (M5), and
deployment (M7) will be documented here as they are implemented.
