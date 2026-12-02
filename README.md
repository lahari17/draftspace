# DraftSpace

A lightweight collaborative document editor: create, edit, upload and share rich-text documents.

> **Status:** milestone M0 (project scaffolding). The app currently serves a placeholder page and a
> health endpoint. Database, authentication, documents, sharing and uploads arrive in later
> milestones — this README is updated as each one lands.

## Tech stack

- **Client:** React 19, TypeScript, Vite, Tailwind CSS v4 (Tiptap editor added in M3)
- **Server:** Node.js, Express 5, TypeScript, Zod
- **Database:** PostgreSQL via Prisma (local PostgreSQL for development and tests, Neon in production — added in M1)
- **Tests:** Vitest + Supertest
- **Hosting:** a single Render web service serving both the API and the built client

See [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions.

## Prerequisites

- Node.js **22.12+** (developed on Node 24) and npm 10+
- PostgreSQL 17 installed locally (needed from M1 onward)

## Project layout

```
draftspace/
├─ package.json       npm workspaces + root scripts
├─ client/            React app (Vite)
└─ server/            Express API (also serves client/dist in production)
```

## Getting started

```bash
npm install
cp server/.env.example server/.env   # values are not required until M1
npm run dev
```

- Client (Vite dev server): http://localhost:5173 — proxies `/api` to the API server
- API: http://localhost:3000/api/health

## Scripts (run from the repository root)

| Command | What it does |
|---|---|
| `npm run dev` | Runs the API (tsx watch) and the Vite dev server together |
| `npm run typecheck` | Type-checks server and client |
| `npm test` | Runs server and client test suites |
| `npm run build` | Builds the client (`client/dist`) and compiles the server (`server/dist`) |
| `npm run start:prod` | Starts the compiled server, which also serves `client/dist` |

To try the production build locally:

```bash
npm run build
# PowerShell:
$env:NODE_ENV="production"; $env:APP_ORIGIN="http://localhost:3000"; npm run start:prod
# bash:
NODE_ENV=production APP_ORIGIN=http://localhost:3000 npm run start:prod
```

Then open http://localhost:3000.

## Configuration

Environment variables are validated at startup; the server exits with a clear message if any are invalid.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `test` or `production` |
| `APP_ENV` | no | value of `NODE_ENV` | Which database environment this process targets |
| `PORT` | no | `3000` | HTTP port |
| `APP_ORIGIN` | in production | `http://localhost:5173` | Public origin of the app |

Templates: [server/.env.example](server/.env.example) (development) and
[server/.env.test.example](server/.env.test.example) (tests). Real `.env` files are gitignored.
