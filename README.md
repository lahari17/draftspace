# DraftSpace

A lightweight collaborative document editor: create, edit, upload and share rich-text documents.

> **Status:** milestone M7-V (deployment on Vercel). The app is feature-complete: sign in, create,
> import, edit, autosave and reopen rich-text documents, and share them as viewer or editor.
> Deployment to Vercel and Neon is described under [Deployment](#deployment-vercel--neon).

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
- **Import** — on *My Documents*, **Import file** turns a `.txt`, `.md` or `.docx` file (up to 4 MB)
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
- **Hosting:** Vercel. The CDN serves the built client, and the Express API runs as one Vercel
  Function on the same origin.

See [ARCHITECTURE.md](ARCHITECTURE.md) for design decisions.

## Prerequisites

- Node.js **22.12+** (developed on Node 24) and npm 10+
- PostgreSQL 17 installed locally and running on `localhost:5432`

## Project layout

```
draftspace/
├─ package.json            npm workspaces + root scripts
├─ vercel.json             Vercel build, rewrites, headers, function settings
├─ api/index.mjs           Vercel Function entry: exports the compiled Express app
├─ client/                 React app (Vite)
└─ server/                 Express API (also serves client/dist when run with start:prod)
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
| `db:seed:prod` | Seed production. Never reads `server/.env`; requires `APP_ENV=production`, `ALLOW_PROD_SEED=true`, a non-local `DATABASE_URL` and a password of 12+ characters |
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
| `PORT` | no | `3000` | HTTP port for the local/compiled server (not used on Vercel) |
| `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL` | no | — | Set automatically by Vercel. In production mode they supply this deployment's own https origins (see [Deployment](#3-environment-variables-settings--environment-variables)) |
| `APP_ORIGIN` | in production, unless set by the platform | `http://localhost:5173` | Public origin of the app (e.g. a custom domain). In production only this origin and the platform's own deployment URLs may make state-changing requests. In development and test, `http://localhost:PORT` and `http://127.0.0.1:PORT` are also allowed |
| `API_PROXY_TARGET` | no | `http://localhost:3000` | Client dev server only: where Vite proxies `/api` |
| `SEED_USER_PASSWORD` | for seeding | — | Password given to the demo accounts |

Templates: [server/.env.example](server/.env.example) (development) and
[server/.env.test.example](server/.env.test.example) (tests).

## Deployment (Vercel + Neon)

Production is one **Vercel** project and a **Neon** PostgreSQL database, configured by
[vercel.json](vercel.json):

- Vercel's CDN serves the Vite build (`client/dist`).
- The unchanged Express app runs as **one Vercel Function** ([api/index.mjs](api/index.mjs)) on
  Fluid compute, in region `cle1`, next to Neon in AWS us-east-2.
- Rewrites send `/api/*` to the function (Express sees the original URL) and every other path to
  `index.html`. The app, API and session cookie therefore share one origin, with no CORS and no
  cross-site cookies.
- `vercel.json` gives static responses exactly the security headers helmet sends from Express,
  and a test keeps the two identical.

| Step | Who | Where |
|---|---|---|
| 1. Create the Neon `preview` branch from `production` | you | Neon console |
| 2. Import the GitHub repository as a Vercel project | you | Vercel dashboard |
| 3. Set environment variables for Production and Preview | you | Vercel dashboard |
| 4. Deploy a preview, migrate the preview branch, verify | Vercel, then you with me | branch push, browser |
| 5. Deploy production, which applies migrations during the build | Vercel (you watch) | Vercel dashboard |
| 6. Seed the demo accounts, once per database | you | your machine |
| 7. Smoke test on the production URL | you, with me | browser |

Secrets never go into the repository, the chat or local `.env` files. The Neon URLs live only in
Vercel's environment settings and, during seeding, in one temporary shell.

### 1. Neon: production database and preview branch

The production database `draftspace_prod` already exists on the Neon branch **`production`**
in AWS US East 2 (Ohio).

1. In the Neon console, open **Branches → New branch**. Name it `preview`, use `production` as
   the parent, and pick the current point in time. A branch is an isolated copy-on-write copy:
   changes made by preview deployments never reach production.
2. For **each** branch (`production` and `preview`), open **Connect**, select
   the database `draftspace_prod`, and copy two strings:
   - **Pooled.** Pooling is on and the host contains `-pooler`. This becomes `DATABASE_URL`.
   - **Direct.** Pooling is off. This becomes `DIRECT_URL`, which migrations use.
     `prisma.config.ts` refuses to migrate through a pooler.

   Each branch has its own host (`ep-…`). Check that the preview strings do **not** use the
   production host.

### 2. Vercel project

1. Sign in at <https://vercel.com> and choose **Add New → Project**. Import the GitHub repository.
2. **Framework Preset:** Other. **Root Directory:** the repository root (`./`). Leave the build,
   output and install settings alone, because `vercel.json` sets them:
   - install: `npm ci --include=dev`;
   - build: `npm run build && npm run db:deploy -w server`;
   - output directory: `client/dist`.
3. **Node.js version:** 24.x. It is read from `engines` in `package.json`; check it under
   Settings → Build and Deployment.
4. Don't deploy yet if you can avoid it: add the variables from step 3 first. If an initial deploy
   starts and fails because the variables are missing, that's harmless. Nothing is migrated without
   them.

### 3. Environment variables (Settings → Environment Variables)

| Variable | Production | Preview | Notes |
|---|---|---|---|
| `DATABASE_URL` | Neon `production`, **pooled** | Neon `preview`, **pooled** | Runtime connection |
| `DIRECT_URL` | Neon `production`, **direct** | Neon `preview`, **direct** | Used by `prisma migrate deploy` during the build |
| `NODE_ENV` | `production` | `production` | |
| `APP_ENV` | `production` | `production` | Builds refuse to migrate without it |
| `APP_ORIGIN` | only for a custom domain | **do not set** | Otherwise derived from Vercel's system variables |

- **Scope every value to exactly one environment.** Don't use "All Environments" for the database
  URLs: a preview must never receive the production database.
- Mark the database URLs **Sensitive**.
- Leave **Development** empty. Local development uses `server/.env`.
- The app reads Vercel's system variables (`VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`,
  `VERCEL_PROJECT_PRODUCTION_URL`) automatically. You don't add them.
- **Allowed origins:**
  - Production allows `https://<production domain>` and this deployment's own `*.vercel.app` URL.
  - A preview allows its branch URL and its deployment URL. It never allows the production domain.

### 4. Preview deployment (verify here first)

1. Push a branch, for example `git push origin HEAD:vercel-preview`. Vercel builds a preview:

   | Build log line | Meaning |
   |---|---|
   | `✓ built in …` | Vite client built |
   | `Generated Prisma Client` | Prisma client generated, server compiled |
   | `Applying migration …` or `No pending migrations to apply.` | `prisma migrate deploy` ran against the **preview** branch |

   If any step fails, the build fails and nothing is published.
2. Preview URLs are protected by **Vercel Authentication** by default. Open the URL while signed in
   to Vercel. For scripted checks, create a **Protection Bypass for Automation** secret (Settings →
   Deployment Protection). Keep it out of the repository.
3. Seed the preview branch (step 6, with the preview **direct** string), then run the checks in
   step 7 on the preview URL.

### 5. Production deployment

Production is always **built as a production deployment**, never by promoting a preview build:

1. Merge the verified branch into `main`, Vercel's production branch (Settings → Environments →
   Production → Branch Tracking), and push. Vercel then runs a new build with the **Production**
   variables. For a rebuild without a new commit, use **Redeploy** on the latest *production*
   deployment.
2. Don't use **Promote to Production** on a preview deployment. A preview was built, and its
   migrations ran, against the preview database, using Preview variables.
3. In the production build log, `prisma migrate deploy` runs against the Neon `production` branch.
   It only applies pending migrations and never drops data, and Prisma's advisory lock serializes
   concurrent builds. Then open
`https://<project>.vercel.app/api/health`, which should return `{"status":"ok","database":"ok"}`.

**Migration rule.** Migrations are applied *before* the new code goes live, while the previous
deployment is still serving. Keep schema changes additive: add first, and remove a column or table
only in a later deployment, once no live code uses it. Both migrations so far are additive.

### 6. Seed the demo accounts (once per database, from your machine)

Use a **new PowerShell window** so the values exist only in that session. Use the **direct**
string of the branch you are seeding (`preview` or `production`), and a demo password of at least 12
characters:

```powershell
cd <path-to>\draftspace
$env:APP_ENV = "production"
$env:ALLOW_PROD_SEED = "true"
$env:DATABASE_URL = "<Neon direct connection string>"
$env:SEED_USER_PASSWORD = "<demo password, 12+ characters>"
npm run db:seed:prod -w server
exit
```

Expected output: `Seeded 3 users and the welcome document on database "draftspace_prod" (production).`

`db:seed:prod` never reads `server/.env`, so nothing can fall back to development settings. It
refuses to run unless `APP_ENV=production`, `ALLOW_PROD_SEED=true`, the database is not local and
the password is long enough. Re-running it is safe: it updates the same three users and the
welcome document.

### 7. Smoke test (preview first, then production)

1. Open the deployment URL. Sign in as **alice** and open the browser console: there should be no
   CSP or other errors. In DevTools → Network, check that the document response has a
   `content-security-policy` header and `/assets/*.js` has `immutable` caching.
2. Create a document and apply bold, italic, underline, H1–H3 and both list types. Wait for
   *All changes saved*, then reload: the formatting should still be there.
3. Reload a deep link such as `/documents/<id>`: the editor opens. A 404 page here would mean the
   SPA rewrite isn't working.
4. Import one `.txt`, one `.md` and one `.docx` file. A file over 4 MB shows the size-limit message
   without being uploaded.
5. Share a document with bob as **Viewer** and with carol as **Editor**.
6. In a private window, sign in as **bob**: the document is read-only. As **carol**, edits save.
7. Edit the same document in two tabs: the stale tab shows the conflict banner.
8. Remove bob's access: bob's next attempt to open the document shows *Document not found*.
9. Sign out, press Back: no document content is shown from the cache.

### Vercel Hobby (free) plan: what affects DraftSpace

| Limit | Effect | How DraftSpace handles it |
|---|---|---|
| Personal, **non-commercial** use only | Commercial use needs Pro | DraftSpace is a personal demonstration |
| 4.5 MB request body | Larger requests are rejected by Vercel before reaching the app | Uploads are capped at **4 MB** (client and server); a platform 413 still shows a readable message |
| Instances share no memory | In-memory rate limits would reset and split across instances | Login and import limits are counted **atomically in PostgreSQL** (`RateLimit` table) |
| No background timers | Nothing periodically cleans up | Expired sessions and rate-limit rows are pruned on sign-in, at most every 10 minutes per instance |
| 300 s maximum duration, 2 GB memory | None for our workloads | `maxDuration: 60` caps runaway requests; conversions take well under a second |
| Monthly 4 active CPU-hours, 1M invocations | Exceeding them pauses the project until the next cycle | Plenty for a demo; check the Usage page now and then |
| Runtime logs kept 1 hour | Errors must be looked at promptly | Check **Logs** right after a failure |
| One WAF rate-limit rule | Optional extra layer | Optional: a rule on `POST /api/auth/login` keyed by IP |
| Cold starts | First request after idle is slower | Fluid compute reuses instances. Neon also suspends when idle, and `/api/health` may briefly report the database as unreachable while it resumes |
