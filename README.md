# DraftSpace

A lightweight collaborative document editor: create, edit, upload and share rich-text documents.

> **Status:** milestone M6 (accessibility and security hardening). Sign in, create, import, edit,
> autosave and reopen rich-text documents, and share them with other users as viewers or editors.
> Deployment (M7) arrives in the next milestone. This README is updated as each one lands.

## Features (so far)

- **Dashboard** — *My Documents* and *Shared with Me* lists with last-edited times, owner and role
  badges, title search, and loading, empty and error states. Create, rename and delete (with
  confirmation) from the list.
- **Editor** — bold, italic, underline, Normal text / Heading 1–3, bulleted and numbered lists,
  undo/redo, with keyboard shortcuts (`Ctrl/⌘+B`, `I`, `U`, `Ctrl/⌘+Shift+7/8`, `Ctrl/⌘+Z`).
  Markdown-style shortcuts also work (`# ` heading, `- ` bullet, `1. ` numbered list).
- **Saving** — changes autosave about a second after you stop typing (at least every 5 seconds while
  typing); `Ctrl/⌘+S` saves immediately. The header shows *Unsaved changes*, *Saving…*,
  *All changes saved*, or *Couldn't save — Retry*. Leaving the page with unsaved edits prompts a warning.
- **Conflicts** — if the document was saved elsewhere in the meantime, your save is rejected rather
  than silently overwriting it, and the editor offers to reload the latest version.
- **Sharing** — the owner opens **Share** (in the editor header or on a dashboard row), enters a
  colleague's email, and chooses **Viewer** or **Editor**. The dialog lists everyone with access, where
  the owner can change roles or remove people. Changes apply immediately.
- **Roles** — viewers see a read-only document; editors can edit and rename; only the owner can share
  or delete. Collaborators can **leave** a shared document from *Shared with Me*. Owned documents
  that are shared show "Shared with N" on the dashboard.
- **Import** — on *My Documents*, **Import file** turns a `.txt`, `.md` or `.docx` file (up to 5 MB)
  into a new document you own, then opens it. Drag and drop or choose a file. Headings (levels 1–3),
  bold, italic, underline, strikethrough and bulleted/numbered lists are kept. Images are dropped,
  and tables, links and level 4–6 headings become plain text; the confirmation message says when that
  happened. The original file is not stored. Each user can import up to 30 files per 15 minutes.
- **Keyboard and screen readers** — a skip link on every page. In the formatting toolbar, Tab
  reaches it once and ←/→ move between controls. Dialogs close with Escape and return focus. Save
  status and errors are announced. Reduced-motion preferences are respected.

To try sharing locally, sign in as alice, share a document with `bob@draftspace.test`, then sign in as
bob (for example in a private window) and open *Shared with Me*.

## Tech stack

- **Client:** React 19, TypeScript, Vite, Tailwind CSS v4 (Tiptap editor added in M3)
- **Server:** Node.js, Express 5, TypeScript, Zod
- **Database:** PostgreSQL via Prisma 7 — local PostgreSQL for development and tests, Neon in production
- **Tests:** Vitest + Supertest against a real (local) PostgreSQL test database
- **Hosting:** a single Render web service serving both the API and the built client

See [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions.

## Prerequisites

- Node.js **22.12+** (developed on Node 24) and npm 10+
- PostgreSQL 17 installed locally and running on `localhost:5432`

## Project layout

```
draftspace/
├─ package.json            npm workspaces + root scripts
├─ client/                 React app (Vite)
└─ server/                 Express API (also serves client/dist in production)
   ├─ prisma/              schema.prisma, migrations/, seed.ts
   ├─ prisma.config.ts     Prisma CLI configuration
   ├─ scripts/             create-local-dbs.sql
   ├─ src/                 application code
   └─ test/                integration tests
```

## Local setup

### 1. Install dependencies

```bash
npm install
```

This also generates the Prisma client (`server/src/generated/`, gitignored).

### 2. Create the local databases (one time)

Development and tests use **separate databases with separate roles**, so tests can never reach
development data. Connect as the PostgreSQL superuser:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql" -U postgres -h localhost
```

Then run the following, choosing your own passwords (the same statements are in
[server/scripts/create-local-dbs.sql](server/scripts/create-local-dbs.sql)):

```sql
CREATE ROLE draftspace_dev_user  LOGIN PASSWORD '<dev-password>'  CREATEDB;
CREATE ROLE draftspace_test_user LOGIN PASSWORD '<test-password>';
CREATE DATABASE draftspace_dev  OWNER draftspace_dev_user;
CREATE DATABASE draftspace_test OWNER draftspace_test_user;
REVOKE CONNECT ON DATABASE draftspace_dev  FROM PUBLIC;
REVOKE CONNECT ON DATABASE draftspace_test FROM PUBLIC;
```

`CREATEDB` is needed because `prisma migrate dev` creates a temporary shadow database.

### 3. Configure environment files

```bash
cp server/.env.example server/.env
cp server/.env.test.example server/.env.test
```

- `server/.env` — development: set the dev password in `DATABASE_URL` and `DIRECT_URL`, and choose a
  `SEED_USER_PASSWORD` (at least 8 characters) for the demo accounts.
- `server/.env.test` — tests: set the test password in both URLs.

URL-encode special characters in passwords (`@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`).
Both files are gitignored.

### 4. Migrate and seed the development database

```bash
npm run db:migrate -w server   # applies migrations to draftspace_dev
npm run db:seed -w server      # creates the demo users and a shared welcome document
```

### 5. Run the app

Run the backend and frontend in **two separate terminals**, both from the repository root:

```bash
# Terminal 1 — API server (restarts automatically when server files change)
npm run dev:server

# Terminal 2 — Vite dev server (hot module reloading)
npm run dev:client
```

Then open **http://localhost:5173** and sign in with a demo account (below).

- The Vite dev server proxies `/api` requests to the API on port 3000, so the browser talks to a single
  origin, just as in production.
- API health check: http://localhost:3000/api/health → `{"status":"ok","database":"ok"}`
- Stop each server with `Ctrl+C` in its terminal.

If the API terminal does not print `DraftSpace server listening on http://localhost:3000` within a
few seconds, check that nothing else is using port 3000 (an earlier server that was not stopped):

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen | Select-Object OwningProcess
```

If port 3000 is taken, the server now exits with "Port 3000 is already in use". Either stop the other
process, or run the API on another port and point the Vite proxy at it:

```powershell
# terminal 1
$env:PORT="3200"; npm run dev:server
# terminal 2
$env:API_PROXY_TARGET="http://localhost:3200"; npm run dev:client
```

If `tsx watch` misbehaves on your machine, the API can also be started without file watching:
`npx tsx src/index.ts` from the `server` directory (restart it manually after changes).

### Running the compiled app locally

```bash
npm run build
cd server && node dist/index.js     # or PORT=3100 node dist/index.js
```

Open **http://localhost:3000** (or the port you chose). With `NODE_ENV=development` the server
accepts requests from its own `http://localhost:PORT` and `http://127.0.0.1:PORT` as well as
`APP_ORIGIN`. To run it locally with `NODE_ENV=production`, set `APP_ORIGIN` to the URL you open
(for example `http://localhost:3000`), because production accepts only `APP_ORIGIN`.

### Demo accounts

The seed creates three users, all with the password from `SEED_USER_PASSWORD`:

| Email | Notes |
|---|---|
| alice@draftspace.test | Owns "Welcome to DraftSpace" |
| bob@draftspace.test | Has **viewer** access to the welcome document |
| carol@draftspace.test | Has **editor** access to the welcome document |

The seed is idempotent: re-running it re-applies the password and shares without duplicating data.

## Scripts

Root (run from the repository root):

| Command | What it does |
|---|---|
| `npm run dev:server` | Runs the API with `tsx watch` on port 3000 (terminal 1) |
| `npm run dev:client` | Runs the Vite dev server on port 5173 (terminal 2) |
| `npm run typecheck` | Type-checks server and client |
| `npm test` | Runs server and client test suites |
| `npm run build` | Builds the client (`client/dist`) and compiles the server (`server/dist`) |
| `npm run start:prod` | Applies pending migrations, then starts the compiled server (serves `client/dist`) |

Database (`npm run <script> -w server`):

| Script | What it does |
|---|---|
| `db:migrate` | `prisma migrate dev` — create/apply migrations on the **local dev** database only |
| `db:deploy` | `prisma migrate deploy` — apply existing migrations (non-destructive) |
| `db:seed` | Seed demo data into the development database |
| `db:seed:prod` | Seed production (requires `APP_ENV=production` and `ALLOW_PROD_SEED=true`) |
| `db:generate` | Regenerate the Prisma client |
| `db:studio` | Open Prisma Studio against the development database |

## Testing

```bash
npm test
```

Server tests run against the local `draftspace_test` database (real PostgreSQL — no mocks).
Before any query runs, the test harness:

1. loads **only** `server/.env.test` (never `server/.env`) and forces `NODE_ENV=test`;
2. refuses to continue unless `APP_ENV=test` and both URLs point to a **localhost** database named
   exactly `draftspace_test`;
3. applies migrations with `prisma migrate deploy`.

Each test empties the tables, and the cleanup re-checks `current_database()` before truncating.
Combined with the per-database roles above, tests cannot modify development or production data.

Destructive Prisma commands (`migrate dev`, `migrate reset`) are also refused by `prisma.config.ts`
unless `APP_ENV=development` and the database host is localhost.

## Configuration

Environment variables are validated at startup; the server exits with a clear message if any are invalid.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | — | Runtime PostgreSQL connection (Neon: pooled string) |
| `DIRECT_URL` | for migrations | — | Direct connection used by Prisma Migrate (local: same as `DATABASE_URL`) |
| `NODE_ENV` | no | `development` | `development`, `test` or `production` |
| `APP_ENV` | no | value of `NODE_ENV` | Which database environment this process targets |
| `PORT` | no | `3000` | HTTP port |
| `APP_ORIGIN` | in production | `http://localhost:5173` | Public origin of the app. In production it is the only origin allowed to make state-changing requests. In development and test, `http://localhost:PORT` and `http://127.0.0.1:PORT` are also allowed |
| `API_PROXY_TARGET` | no | `http://localhost:3000` | Client dev server only: where Vite proxies `/api` |
| `SEED_USER_PASSWORD` | for seeding | — | Password given to the demo accounts |

Templates: [server/.env.example](server/.env.example) (development) and
[server/.env.test.example](server/.env.test.example) (tests).

Production deployment (Render + Neon) instructions are added in milestone M7.
