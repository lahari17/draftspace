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

- **Content-Security-Policy** set by `helmet`, built explicitly with `useDefaults: false`:
  - `default-src`, `script-src`, `style-src`, `connect-src` and `font-src` are all `'self'`;
  - `img-src 'self' data:`;
  - `script-src-attr 'none'`, `object-src 'none'` and `frame-ancestors 'none'`;
  - `base-uri 'self'` and `form-action 'self'`;
  - `upgrade-insecure-requests` in production only.

  There is no `'unsafe-inline'` for scripts or styles. Tiptap's runtime `<style>` tag is disabled
  (`injectCSS: false`) and its base CSS lives in `client/src/index.css`. ProseMirror sets styles only
  through the CSSOM, which CSP permits. A client test asserts that no style tag is injected, and a
  server test pins the policy.
- Other helmet headers: HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Opener-Policy: same-origin`, and `X-Frame-Options`.
- `Cache-Control: no-store` on every `/api` response, errors included, so private document data is
  never kept in browser or proxy caches. This matters on shared computers and for the back button
  after sign-out.
- `x-powered-by` is disabled. `trust proxy` is enabled in production, because Render terminates TLS.
- The JSON body limit is 2 MB.
- Configuration and secrets come only from environment variables; `.env` files are gitignored.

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

## Authentication

Seeded accounts sign in with email and password; there is no self-registration.

| Endpoint | Behavior |
|---|---|
| `POST /api/auth/login` | Validates `{email, password}` (email trimmed and lowercased), verifies with bcrypt, creates a session, sets the cookie, returns `{ user }` |
| `POST /api/auth/logout` | Deletes the current session row and clears the cookie (`204`) |
| `GET /api/auth/me` | Returns `{ user }` for a valid session, otherwise `401` |

**Sessions are opaque, database-backed tokens** rather than JWTs:

- Login generates 32 random bytes (base64url) as the token; only its SHA-256 is stored in
  `Session.tokenHash`, so a database leak does not expose usable sessions.
- Cookie `ds_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`, 7-day `Max-Age`, and `Secure` when
  `NODE_ENV=production`.
- `requireAuth` hashes the cookie, loads the session and user, rejects (and deletes) expired
  sessions, and attaches `req.user`. Logout really ends the session server-side, which a stateless
  JWT cannot do without extra infrastructure.
- Expired sessions for a user are pruned at that user's next login.
- Sessions are rotated: if the browser already sent a session cookie when signing in, that session is
  deleted before the new one is issued, so an old or planted token never survives a sign-in.

**Credential handling.** Unknown email and wrong password return the same `401
INVALID_CREDENTIALS` message, and an unknown email still performs a bcrypt comparison against a dummy
hash so both paths take similar time. Responses never include `passwordHash`.

**Brute-force protection.** `express-rate-limit` allows 10 *failed* login attempts per IP per 15
minutes (successful logins are not counted) and then returns `429 TOO_MANY_ATTEMPTS`. The limiter
uses in-memory storage, which is appropriate for a single instance; multiple instances would need a
shared store.

**CSRF.** All API routes share one origin with the client, and:

1. `SameSite=Lax` keeps the session cookie off cross-site `POST`/`PATCH`/`PUT`/`DELETE` requests;
2. `originCheck` rejects a state-changing request with `403 BAD_ORIGIN` when its `Origin` header is
   not on an explicit allowlist (`ALLOWED_ORIGINS`, computed in `config/env.ts`):
   - **production:** `APP_ORIGIN` only;
   - **development and test:** `APP_ORIGIN` (the Vite dev server, which proxies `/api` and keeps the
     browser's Origin) plus this server's own `http://localhost:PORT` and `http://127.0.0.1:PORT`,
     so the compiled app served by Express also works locally.

   The list is never derived from the request's `Host` header, because DNS rebinding could make
   that attacker-controlled. `APP_ORIGIN` is normalized (scheme, host and port only), so a trailing
   slash cannot break the match. When `Origin` is absent, it rejects the request if the browser sent
   `Sec-Fetch-Site: cross-site`. Requests with neither header come from non-browser clients, which
   cannot carry out CSRF, so they are allowed;
3. `requireJsonBody` rejects a state-changing request with `415` unless its body is JSON. Multipart
   is accepted only on `/documents/import`, so HTML form posts (urlencoded, text, or multipart to any
   other route) never reach handlers.

### Client

- `api/client.ts` — `apiFetch()` wraps `fetch` (same-origin credentials, JSON encoding) and converts
  error responses and network failures into a typed `ApiError` with field-level validation messages.
- `auth/useAuth.ts` — TanStack Query hooks: `useCurrentUser()` (`/auth/me`; a `401` resolves to
  `null`), `useLogin()` and `useLogout()`. Logout clears cached data even if the request fails.
- `api/queryClient.ts` — any `401` from any request marks the user as signed out, so an expired
  session sends the user back to the login page; only network errors and `5xx` are retried.
- `auth/RequireAuth.tsx` — route guard: shows a loading state, an error state with retry, or
  redirects to `/login` remembering the requested path; after sign-in the user returns there (only
  in-app paths are accepted, preventing open redirects).
- Pages: `LoginPage` (labeled fields, inline and form-level errors, demo account shortcuts),
  `AppLayout` (header, My Documents / Shared with Me navigation, user name, sign out),
  placeholder `DocumentsPage` views, and `NotFoundPage`.

## Documents API

All routes require a session. Errors follow the standard error format.

| Method & path | Minimum role | Behavior |
|---|---|---|
| `GET /api/documents?scope=owned\|shared` | — | Metadata only (`id`, `title`, timestamps, `owner`, `myRole`), newest `updatedAt` first. `owned` = documents I own; `shared` = documents shared with me |
| `POST /api/documents` | — | `{ title? }` → `201` with a new document (default title "Untitled document", one empty paragraph) |
| `GET /api/documents/:id` | viewer | Full document: `content`, `version`, `owner`, `myRole` |
| `PATCH /api/documents/:id` | editor | `{ title? }` renames (version unchanged); `{ content, version }` saves content; both may be combined |
| `DELETE /api/documents/:id` | owner | `204`; shares are removed by cascade |

**Authorization** is decided in one place, `documents/access.ts`: `getDocumentRole()` returns
`owner` (owner column), `editor` / `viewer` (share row), or `null`. `requireDocumentRole()` maps
`null` to **404** (the response does not reveal whether the document exists) and an insufficient role
to **403**. Malformed ids are also 404. List queries are always filtered by the caller.

### Rich-text content and validation

Content is stored as Tiptap / ProseMirror JSON in a `jsonb` column — never HTML. On every save the
server:

1. rejects payloads over 1 MB (`413 CONTENT_TOO_LARGE`);
2. parses the JSON with `Node.fromJSON()` against a ProseMirror schema built (`getSchema()`) from
   **the same Tiptap extension configuration as the client** and runs `node.check()`, rejecting
   unknown node or mark types and invalid nesting (`400 INVALID_CONTENT`);
3. stores the schema-normalized JSON (`node.toJSON()`), which fills default attributes and drops
   attributes the schema does not define. This is the same shape the editor's `getJSON()` produces,
   so normalization is stable across saves.

The schema is StarterKit with headings limited to H1–H3 and links disabled (not offered in the UI).
`server/src/documents/editorSchema.ts` and `client/src/editor/extensions.ts` must stay in sync; tests
on both sides pin the exact node and mark names so drift fails CI. The client renders stored JSON
only through the editor (no `dangerouslySetInnerHTML`).

Note: PostgreSQL `jsonb` does not preserve object key order; content is semantically identical after
a round trip (deep-equal), which is what the tests assert.

### Saving and concurrency

- `Document.version` implements **optimistic concurrency**. A content save sends the version it was
  based on, and the server runs `UPDATE … WHERE id = $1 AND version = $2` with `version + 1`. If no row
  matches, it responds `409 VERSION_CONFLICT` with the current version, so two people editing the
  same document cannot silently overwrite each other. Real-time co-editing is out of scope.
- Renames do not change `version`, so renaming never conflicts with an in-progress content save.

### Editor client

- `editor/autosave.ts` — a framework-independent `AutosaveController` (unit-tested with fake timers):
  debounces edits (1 s) with a 5 s maximum wait, keeps one request in flight and only sends the latest
  content, keeps content pending after a failure (Retry / next edit saves it), and stops on a 409.
- `editor/useAutosave.ts` — binds the controller to React, saves on `Ctrl/⌘+S`, warns on
  `beforeunload` with unsaved changes, and flushes pending edits when leaving the editor.
- `editor/DocumentEditor.tsx` — page layout (header with back link, inline title, save status,
  sticky formatting toolbar, page-style canvas, word count), read-only mode for viewers, and the
  conflict banner with "Reload document".
- `editor/Toolbar.tsx` — `role="toolbar"`, buttons with `aria-label`, `aria-pressed` and shortcut
  tooltips; a native `<select>` for Normal text / Heading 1–3. State comes from `useEditorState`,
  so only the toolbar re-renders on selection changes.
- `pages/EditorPage.tsx` — loads the document (always fresh: `gcTime: 0`), shows loading, not-found
  and error states, and remounts the editor after a conflict reload. It is **lazy-loaded**, so
  Tiptap is downloaded only when a document is opened (main bundle ~378 kB, editor chunk ~415 kB,
  before gzip).

### Dashboard client

`pages/DocumentsPage.tsx` serves both *My Documents* and *Shared with Me*: a list with full-row links,
owner and role badges, relative "last edited" times (absolute time on hover), client-side title
search, skeleton loading, empty states with a call to action, and an error state with retry.
Rename and delete use dialogs built on the native `<dialog>` element (focus handling, Escape and
backdrop to close); results are confirmed with toasts. Actions are shown only when the user's role
allows them; the server enforces the same rules regardless.

## Sharing

### Permission model: viewer / editor roles

The requirements asked whether basic sharing (any grant = full edit access) or viewer/editor
permissions fit this product. DraftSpace uses **viewer/editor roles**:

- The extra cost is small: one enum column on the existing share row, one rank comparison in the
  access helper, and one select in the dialog.
- The product value is real: sharing a document "for review" without allowing edits is one of the
  most common sharing needs, and adding roles later would require a migration and UI rework.
- Finer-grained permissions (commenter, per-section rights, groups, link sharing) were not added;
  they are not required and would add complexity out of proportion to their value here.

| Capability | Owner | Editor | Viewer | No access |
|---|:-:|:-:|:-:|:-:|
| Open / read | ✓ | ✓ | ✓ | 404 |
| Edit content, rename | ✓ | ✓ | 403 | 404 |
| Delete document | ✓ | 403 | 403 | 404 |
| See collaborators, share, change roles, remove people | ✓ | 403 | 403 | 404 |
| Leave (remove own access) | — | ✓ | ✓ | 404 |

Ownership is a column on `Document`, not a share, so the owner can never be removed or downgraded
through sharing, and there is exactly one owner per document. Ownership transfer is not supported.

### Sharing API

Mounted under the documents router (`/api/documents/:id/shares`); all routes require a session.

| Method & path | Who | Behavior |
|---|---|---|
| `GET /api/documents/:id/shares` | owner | `{ shares: [{ user, role, createdAt }] }`, oldest first |
| `PUT /api/documents/:id/shares` | owner | `{ email, role: 'viewer' \| 'editor' }`; creates (`201`) or updates the role (`200`). Unknown email → `404 USER_NOT_FOUND`; the owner's own email → `400 CANNOT_SHARE_WITH_SELF` |
| `DELETE /api/documents/:id/shares/:userId` | owner, or that user | Revokes access (`204`); `404` if that user had no share |

- People are invited by the email of an existing account (seeded accounts; there is no sign-up or
  invitation email). Emails are matched case-insensitively.
- Revealing whether an email has an account is acceptable here: only the document owner can call
  this endpoint, and accounts are seeded within one team.
- `PUT` is idempotent (upsert on the `(documentId, userId)` primary key), so changing a role and
  adding a person share one code path and can never create duplicate shares.
- Authorization goes through the same `documents/access.ts` helpers as document routes, and every
  request re-reads the share row, so revocations and role changes take effect on the very next
  request. An open editor whose access was revoked or downgraded gets 403/404 on its next save and
  shows a "your edit access was removed" banner with a reload button.
- Dashboard list items include `shareCount` so owned documents can show "Shared with N".

### Client

- `api/sharing.ts` — `useShares`, `useShareDocument` (add or change role), `useRemoveShare`
  (remove someone, or leave). Mutations refresh the share list and the dashboard lists.
- `components/sharing/ShareDialog.tsx` — email field with role select and inline errors from the
  API (unknown account, self-share, invalid email), the owner row, and one row per collaborator
  with an accessible role select and a remove button; loading, empty and error states; toasts.
- `components/sharing/LeaveDialog.tsx` — confirmation for leaving a shared document.
- The dashboard shows Share / Rename / Delete or Rename / Leave per row according to the role, and
  the editor header shows **Share** only to the owner. These are conveniences; the server enforces
  every rule independently.

### Tests

`server/test/sharing.test.ts` runs a full **authorization matrix**: 8 actions (read, save, rename,
delete, list shares, add share, change role, remove someone else) × 4 actors (owner, editor,
viewer, stranger) against the real test database, plus validation, immediate revocation and
downgrade, leaving, cascade on delete, and persistence of share rows.

## Development workflow

The API (`npm run dev:server`, `tsx watch`) and the Vite dev server (`npm run dev:client`) run in
separate terminals. An earlier single-command setup using `concurrently` did not reliably start the
API on the development machine (Windows), so it was removed in favor of two plain processes; Vite
proxies `/api` to port 3000 so the browser still sees one origin.

## File import

`POST /api/documents/import` (authenticated, multipart) takes one file in the `file` field and an
optional `title` field, converts it to editor JSON, and creates a new document owned by the
uploader. It responds `201 { document, notes }`, where `notes` lists content that could not be
represented, such as "Images were not imported.".

### Formats

| Format | Why support it | Conversion |
|---|---|---|
| `.txt` | Universal; notes and exports from any tool | Blank lines separate paragraphs; single line breaks become hard breaks |
| `.md` / `.markdown` | Common for developer notes and docs; maps closely to the editor's formatting | `marked` (GFM) → HTML → Tiptap JSON |
| `.docx` | Most real-world documents come from Word or Google Docs | `mammoth` → HTML → Tiptap JSON |

All three are supported. `.txt` and `.md` are cheap to add. `.docx` costs more because of ZIP parsing
and mammoth, but it is the most valuable for users. PDF, `.doc`, `.rtf` and `.odt` are out of scope.

Markdown and Word files take the same path. HTML is generated, then `imports/htmlToContent.ts` parses
it with happy-dom's `DOMParser` and ProseMirror's `DOMParser` for the editor schema. The happy-dom
window is configured explicitly (`SANDBOX_SETTINGS`) rather than relying on library defaults:
- JavaScript evaluation is off;
- scripts, stylesheets, images and iframes are never loaded;
- all navigation is disabled;
- a fetch interceptor answers every request with 403 without touching the network.

`DOMParser` documents also never run scripts. Anything the editor schema does not define is dropped,
including unknown elements, attributes, styles and event handlers, so the schema acts as the
sanitizer. The result then passes through the same `validateDocumentContent` check as every save.
HTML is never stored.

**Fidelity.** These are kept: paragraphs, headings 1–3, bold, italic, underline, strikethrough, inline
code, code blocks, blockquotes, and bulleted and numbered lists. Word's *Title* and *Subtitle* styles
become H1 and H2. These are not kept, and the response notes say so:
- images are dropped, and mammoth never reads them;
- tables are flattened to text;
- links are kept as text only, because the link mark is disabled;
- H4–H6 become normal text.

Word comments, headers, footers, footnotes, fonts, colors and alignment are dropped without a note.
Raw HTML in Markdown is escaped and shown as literal text, never interpreted.

### Validation and limits (`imports/fileValidation.ts`, `imports/import.routes.ts`)

- **Multer** with in-memory storage, so files are never written to disk. Limits: 5 MB per file,
  exactly one file, at most 2 small text fields, 3 multipart parts.
- **Type:** an extension allowlist (`.txt`, `.text`, `.md`, `.markdown`, `.docx`). The browser's MIME
  type must be consistent with the extension; an empty value or `application/octet-stream` is
  accepted, since browsers often report those.
- **Content sniffing:**
  - text formats must be valid UTF-8 (strict decoding, with an optional BOM) and contain no NUL bytes;
  - `.docx` must start with the ZIP signature and contain `word/document.xml`.
- **ZIP-bomb mitigation** (`assertSafeDocx`), which runs before mammoth sees the file:
  1. *Metadata pre-check:* the central directory is read. The file is rejected if it uses ZIP64, has
     more than 2,000 entries, or declares more than 50 MB uncompressed. This is a cheap early exit
     only.
  2. *Actual decompressed bytes:* every entry is inflated with Node's zlib using `maxOutputLength`
     set to the remaining budget, which is shared across the whole archive (50 MB in total). zlib
     stops as soon as output would exceed the budget, so no more than 50 MB is ever produced,
     whatever sizes the archive declares.
     - Encrypted entries, compression methods other than stored or deflate, and corrupt streams are
       rejected.
     - Entries are located exactly as mammoth's ZIP reader (jszip) locates them: by central
       directory offset and compressed size. The bytes checked are therefore the bytes mammoth will
       decompress.
     - The cost is one extra inflate pass of at most 50 MB per accepted upload.
- **XML entity expansion:** mammoth's XML parser (`@xmldom/xmldom`) does not expand entities
  declared in a DTD. A "billion laughs" `document.xml` fails immediately with 422, and a regression
  test pins this.
- **Errors:**

  | Status | Code | Cause |
  |---|---|---|
  | 400 | `NO_FILE` | No file was sent |
  | 400 | `BAD_UPLOAD` | Wrong field name, more than one file, or a malformed body |
  | 400 | `UNSUPPORTED_FILE_TYPE` | Extension not allowed, or MIME type contradicts it |
  | 413 | `FILE_TOO_LARGE` | File is over 5 MB |
  | 422 | `INVALID_FILE` | Corrupt, binary, not UTF-8, or not a Word document |
  | 422 | `EMPTY_FILE` | File has 0 bytes |
  | 422 | `EMPTY_DOCUMENT` | Converted document contains no text |

- **Title:** taken from the `title` field, which the client fills from the file name, because
  multipart file names are not reliably UTF-8-encoded. Otherwise the server uses the file name
  without its extension, or "Untitled document". The title is truncated to 200 characters.

### Client

`components/documents/UploadDialog.tsx` opens from **Import file**, which appears in the *My
Documents* header and in its empty state. The dialog:
- offers a drop zone and a keyboard-accessible file input (with `accept` set);
- states the supported formats and the size limit;
- pre-checks extension, emptiness and size so users get a quick message (the server re-validates
  everything);
- shows server errors inline;
- on success, refreshes the lists, shows a toast that includes any notes, and opens the new document.

The hook is `useImportDocument` in `api/documents.ts`.

### Tests

`server/test/import.test.ts` builds real `.docx` packages in code with jszip
(`test/fixtures/docx.ts`), including styles and numbering parts. It covers:
- conversion of each format: headings, marks, lists, hard breaks, BOM and non-ASCII text;
- escaping of raw HTML in Markdown;
- the notes;
- persistence and ownership;
- every rejection path, including a declared 60 MB ZIP bomb and a file renamed to `.docx`.

`server/test/importSafety.test.ts` covers the hardening:
- **ZIP archives:**
  - a 60 MB bomb that declares only 1 KB per entry;
  - two 30 MB entries that are each under the limit but exceed it together;
  - corrupt deflate data, encrypted entries and unknown compression methods.
- **XML:** a billion-laughs document.
- **HTML sandbox:** a local HTTP server records every request while hostile HTML is converted. The
  test asserts that no request arrives and no script output appears. The HTML includes:
  - inline and external scripts, SVG scripts, event handlers and `javascript:` URLs;
  - stylesheets, `@import` and preloads;
  - images, iframes, `<object>`, `<embed>`, media elements, meta refresh, `<base>` and forms.

  A positive control proves the server does record requests, and a further test pins the sandbox
  settings and checks that direct `fetch` and synchronous XHR from the window are refused.

After every rejection the test asserts that no document was created. `client/.../upload.test.tsx`
covers the dialog flow, client-side checks and error display.

## Accessibility

- Every page starts with a **skip link** as its first Tab stop:
  - on the dashboard, "Skip to content" moves focus to `<main>`;
  - in the editor, "Skip to document" puts the cursor in the document body.
- The editor body is a labelled multi-line text box (`role="textbox"`, `aria-multiline`,
  `aria-readonly` for viewers).
- The formatting **toolbar** follows the ARIA toolbar pattern:
  - it is one Tab stop;
  - ←/→ move between controls, and Home/End jump to the first and last;
  - the last control used stays the Tab stop;
  - toggle buttons expose `aria-pressed`, and every control has a label and shows its shortcut in
    the tooltip.
- Dialogs use the native `<dialog>`, which traps focus, restores it on close, and closes on Escape.
- The save status is announced through a polite live region, and errors use `role="alert"`.
- Visible focus rings are on every interactive element.
- Dashboard row actions appear on hover or focus only for mouse users on wide screens. On touch
  devices (no hover) they are always visible.
- `prefers-reduced-motion` turns off skeleton pulsing and the gap-cursor blink.

## Security review (M6)

A review of the full codebase found the issues below, all fixed in M6. Each has a regression test in
`server/test/security.test.ts` or `client/src/pages/accessibility.test.tsx`:

| Finding | Fix |
|---|---|
| CSP allowed inline styles (needed only for Tiptap's injected `<style>`) | Moved the CSS into the stylesheet; strict policy with explicit directives |
| API responses could be cached | `Cache-Control: no-store` on `/api` |
| Multipart bodies were accepted on every route. They are a "simple" cross-site form encoding, and SameSite plus the Origin check already blocked them, but nothing else did | Multipart accepted only on the import route |
| A browser request with no Origin header was not checked further | Also reject `Sec-Fetch-Site: cross-site` |
| A session cookie present at sign-in stayed valid | Session rotation at login |
| Import conversion is CPU-heavy but had no rate limit | 30 imports per user per 15 minutes (`429 TOO_MANY_IMPORTS`) |
| Only one origin was allowed, so the compiled app on `localhost:3000` was rejected during local verification | Explicit per-environment origin allowlist (production unchanged: `APP_ORIGIN` only) |
| The editor treated every 403 as revoked access, including `BAD_ORIGIN` | The access banner appears only for `403 FORBIDDEN` and `404 NOT_FOUND`. Other failures show "Couldn't save" with Retry and the server's reason |
| Express 5 passes listen errors to the `listen` callback, so a taken port logged "listening" and exited with code 0 | Startup errors are reported and exit with code 1 |

Import-specific hardening (actual decompression limits, the HTML sandbox, XML entities) is
described under *File import*.

**Reviewed and accepted (by design, or out of scope for this version):**
- **Sharing reveals whether an email has an account.** `PUT …/shares` returns `404 USER_NOT_FOUND`
  for an unknown email, and only signed-in users can call it. This is standard for document sharing:
  users need to know why a share failed.
- **Rate limiters are in memory and per instance.** That is correct for the single Render instance,
  but scaling out would need a shared store.
- **The login limit is per IP, not per account.** Very slow, distributed guessing against one account
  is not throttled. There is no self-registration, and the demo passwords are chosen at deploy time.
- **Sessions last 7 days without sliding renewal, and are not bound to an IP or device.**
  Sign-out deletes the session server-side.
- **The cookie name has no `__Host-` prefix.** The prefix requires `Secure`, which local HTTP
  development cannot use. `Path=/`, no `Domain`, and `Secure` in production give the same scoping.

## Deployment

```
GitHub (main) ──push──> Render web service "draftspace" (Node 24, free plan, Ohio)
                          build:  npm ci --include=dev && npm run build
                          start:  prisma migrate deploy && node server/dist/index.js
                          health: GET /api/health
                                 │ DATABASE_URL (pooled)      │ DIRECT_URL (direct, migrations)
                                 ▼                            ▼
                          Neon PostgreSQL 17 — database draftspace_prod (AWS us-east-2)
```

- **One service, one origin.** Express serves `/api/*` and the built client from `client/dist`, with
  an SPA fallback. There is no CORS and no cross-site cookies. Render terminates TLS, and the server
  trusts exactly one proxy hop (`trust proxy 1`), which is Render's guidance. Render appends the
  client address to `X-Forwarded-For` without stripping incoming values, so trusting more hops would
  let clients spoof the IP the rate limiter sees.
- **Blueprint** (`render.yaml`): runtime, region and plan, build and start commands, the health
  check, and non-secret variables (`NODE_VERSION=24`, `NODE_ENV`, `APP_ENV`). `DATABASE_URL` and
  `DIRECT_URL` are `sync: false`, so Render asks for them and they never appear in the repository.
- **Build:** `--include=dev` is required because `NODE_ENV=production` would otherwise make
  `npm ci` skip TypeScript, Vite and the other build tools. `postinstall` and the server build
  both run `prisma generate`. The generated client is not committed.
- **Migrations at start.** `prisma migrate deploy` runs before the server starts. Render's
  pre-deploy command is a paid feature, which is why this happens at start. The command is
  idempotent and non-destructive; a failed migration stops the start, so the previous deploy keeps
  serving. Destructive commands (`migrate dev` and `reset`) are refused outside local development
  by `prisma.config.ts`.
- **Origin.** `APP_ORIGIN`, if set, is the only allowed origin in production. Otherwise the server
  uses `RENDER_EXTERNAL_URL`, which Render sets to `https://<service>.onrender.com`. If neither is
  present, startup fails.
- **Connections.** The app uses Neon's pooled endpoint (PgBouncer) through `@prisma/adapter-pg`,
  with one pool per process. Migrations use the direct endpoint, which Prisma Migrate requires.
- **Seeding** (`db:seed:prod`) runs once from a developer machine. It has its own guards
  (`resolveSeedConfig`, unit-tested):
  - `server/.env` is never read, so a missing variable can't fall back to development values;
  - it requires `APP_ENV=production` and `ALLOW_PROD_SEED=true`;
  - the database must not be local;
  - the password must be at least 12 characters.

  The development seed, in turn, refuses non-local databases.
- **Verified before deployment** by copying only the files Git would commit (no `.env`, no
  `node_modules`) into a clean directory. There, the exact Render build command was run with
  `NODE_ENV=production`, then the start command with production settings against a local
  database. The checks were: migrations check and server start, `/api/health`, the full workflow
  (sign in, save, rename, share, import, sign out), the production-only CSP directive
  `upgrade-insecure-requests`, HSTS, and the `Secure; HttpOnly; SameSite=Lax` session cookie.
