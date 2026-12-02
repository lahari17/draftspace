import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { WELCOME_CONTENT } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { createUser, prisma, resetDatabase, signIn } from './helpers.js';

type Agent = Awaited<ReturnType<typeof signIn>>;
type Actor = 'owner' | 'editor' | 'viewer' | 'stranger';

const app = createApp();
const users = {} as Record<Actor, { id: string; email: string; agent: Agent }>;
let docId: string;

beforeEach(async () => {
  await resetDatabase();
  for (const actor of ['owner', 'editor', 'viewer', 'stranger'] as const) {
    const email = `${actor}@example.com`;
    const user = await createUser(email, actor[0]!.toUpperCase() + actor.slice(1));
    users[actor] = { id: user.id, email, agent: await signIn(app, email) };
  }
  const created = await users.owner.agent.post('/api/documents').send({ title: 'Team plan' });
  docId = created.body.document.id;
  expect((await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: users.editor.email, role: 'editor' })).status).toBe(201);
  expect((await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: users.viewer.email, role: 'viewer' })).status).toBe(201);
});

/** Current content version, read as the owner. */
const currentVersion = async () =>
  (await users.owner.agent.get(`/api/documents/${docId}`)).body.document.version as number;

// Each action returns the HTTP status for the given actor. Actions that mutate are run on a fresh
// database per test (beforeEach), so they never affect each other.
const ACTIONS: Record<string, (actor: Actor) => Promise<number>> = {
  'read document': async (a) => (await users[a].agent.get(`/api/documents/${docId}`)).status,
  'save content': async (a) =>
    (await users[a].agent.patch(`/api/documents/${docId}`).send({ content: WELCOME_CONTENT, version: await currentVersion() })).status,
  rename: async (a) => (await users[a].agent.patch(`/api/documents/${docId}`).send({ title: `Renamed by ${a}` })).status,
  delete: async (a) => (await users[a].agent.delete(`/api/documents/${docId}`)).status,
  'list shares': async (a) => (await users[a].agent.get(`/api/documents/${docId}/shares`)).status,
  'add a share': async (a) => {
    const newcomer = await createUser(`new-${a}@example.com`);
    return (await users[a].agent.put(`/api/documents/${docId}/shares`).send({ email: newcomer.email, role: 'viewer' })).status;
  },
  'change a role': async (a) =>
    (await users[a].agent.put(`/api/documents/${docId}/shares`).send({ email: users.viewer.email, role: 'editor' })).status,
  "remove someone else's access": async (a) => {
    const target = a === 'viewer' ? users.editor : users.viewer;
    return (await users[a].agent.delete(`/api/documents/${docId}/shares/${target.id}`)).status;
  },
};

// Expected status per action and actor.
const MATRIX: Record<string, Record<Actor, number>> = {
  'read document': { owner: 200, editor: 200, viewer: 200, stranger: 404 },
  'save content': { owner: 200, editor: 200, viewer: 403, stranger: 404 },
  rename: { owner: 200, editor: 200, viewer: 403, stranger: 404 },
  delete: { owner: 204, editor: 403, viewer: 403, stranger: 404 },
  'list shares': { owner: 200, editor: 403, viewer: 403, stranger: 404 },
  'add a share': { owner: 201, editor: 403, viewer: 403, stranger: 404 },
  'change a role': { owner: 200, editor: 403, viewer: 403, stranger: 404 },
  "remove someone else's access": { owner: 204, editor: 403, viewer: 403, stranger: 404 },
};

describe('authorization matrix', () => {
  const cases = Object.entries(MATRIX).flatMap(([action, byActor]) =>
    (Object.entries(byActor) as [Actor, number][]).map(([actor, status]) => [action, actor, status] as const),
  );

  it.each(cases)('%s as %s → %i', async (action, actor, expected) => {
    expect(await ACTIONS[action]!(actor)).toBe(expected);
  });

  it('unauthenticated requests get 401 on every sharing route', async () => {
    expect((await request(app).get(`/api/documents/${docId}/shares`)).status).toBe(401);
    expect((await request(app).put(`/api/documents/${docId}/shares`).send({ email: 'x@example.com', role: 'viewer' })).status).toBe(401);
    expect((await request(app).delete(`/api/documents/${docId}/shares/${users.viewer.id}`)).status).toBe(401);
  });
});

describe('sharing', () => {
  it('lists collaborators with their roles for the owner', async () => {
    const res = await users.owner.agent.get(`/api/documents/${docId}/shares`);
    expect(res.body.shares.map((s: { user: { email: string }; role: string }) => [s.user.email, s.role])).toEqual([
      ['editor@example.com', 'editor'],
      ['viewer@example.com', 'viewer'],
    ]);
    expect(res.body.shares[0].user).not.toHaveProperty('passwordHash');
  });

  it('shows the document under "Shared with me" with the right role, and counts shares for the owner', async () => {
    const editorView = await users.editor.agent.get('/api/documents?scope=shared');
    expect(editorView.body.documents).toMatchObject([{ id: docId, myRole: 'editor', owner: { email: 'owner@example.com' } }]);
    const viewerView = await users.viewer.agent.get('/api/documents?scope=shared');
    expect(viewerView.body.documents).toMatchObject([{ id: docId, myRole: 'viewer' }]);
    expect((await users.stranger.agent.get('/api/documents?scope=shared')).body.documents).toEqual([]);

    const ownerView = await users.owner.agent.get('/api/documents?scope=owned');
    expect(ownerView.body.documents).toMatchObject([{ id: docId, myRole: 'owner', shareCount: 2 }]);
  });

  it('matches emails case-insensitively', async () => {
    const res = await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: '  STRANGER@Example.com ', role: 'viewer' });
    expect(res.status).toBe(201);
    expect(res.body.share).toMatchObject({ user: { email: 'stranger@example.com' }, role: 'viewer' });
  });

  it('updates the role of an existing share instead of duplicating it', async () => {
    const res = await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: users.viewer.email, role: 'editor' });
    expect(res.status).toBe(200);
    expect(await prisma.documentShare.count({ where: { documentId: docId } })).toBe(2);
    expect((await users.viewer.agent.get(`/api/documents/${docId}`)).body.document.myRole).toBe('editor');
  });

  it('rejects unknown emails, self-sharing, invalid emails and invalid roles', async () => {
    const unknown = await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: 'nobody@example.com', role: 'viewer' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('USER_NOT_FOUND');

    const self = await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: users.owner.email, role: 'editor' });
    expect(self.status).toBe(400);
    expect(self.body.error.code).toBe('CANNOT_SHARE_WITH_SELF');

    const badEmail = await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: 'not-an-email', role: 'viewer' });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.error.code).toBe('VALIDATION');

    const badRole = await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: users.stranger.email, role: 'owner' });
    expect(badRole.status).toBe(400);
  });

  it('returns 404 when removing someone who has no access, or with a malformed id', async () => {
    expect((await users.owner.agent.delete(`/api/documents/${docId}/shares/${users.stranger.id}`)).status).toBe(404);
    expect((await users.owner.agent.delete(`/api/documents/${docId}/shares/not-a-uuid`)).status).toBe(404);
  });

  it('returns 404 for shares of documents that do not exist', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await users.owner.agent.get(`/api/documents/${missing}/shares`)).status).toBe(404);
    expect((await users.owner.agent.put(`/api/documents/${missing}/shares`).send({ email: users.stranger.email, role: 'viewer' })).status).toBe(404);
  });
});

describe('revocation and role changes take effect immediately', () => {
  it('revoked users lose access at once', async () => {
    expect((await users.owner.agent.delete(`/api/documents/${docId}/shares/${users.editor.id}`)).status).toBe(204);
    expect((await users.editor.agent.get(`/api/documents/${docId}`)).status).toBe(404);
    expect((await users.editor.agent.patch(`/api/documents/${docId}`).send({ title: 'x' })).status).toBe(404);
    expect((await users.editor.agent.get('/api/documents?scope=shared')).body.documents).toEqual([]);
  });

  it('downgrading an editor to viewer blocks further edits', async () => {
    await users.owner.agent.put(`/api/documents/${docId}/shares`).send({ email: users.editor.email, role: 'viewer' });
    const res = await users.editor.agent.patch(`/api/documents/${docId}`).send({ content: WELCOME_CONTENT, version: await currentVersion() });
    expect(res.status).toBe(403);
  });

  it('collaborators can leave a shared document; the owner cannot be removed', async () => {
    expect((await users.viewer.agent.delete(`/api/documents/${docId}/shares/${users.viewer.id}`)).status).toBe(204);
    expect((await users.viewer.agent.get(`/api/documents/${docId}`)).status).toBe(404);
    // The owner has no share row; ownership cannot be revoked through sharing.
    expect((await users.owner.agent.delete(`/api/documents/${docId}/shares/${users.owner.id}`)).status).toBe(404);
    expect((await users.owner.agent.get(`/api/documents/${docId}`)).body.document.myRole).toBe('owner');
  });

  it('deleting the document removes all of its shares', async () => {
    await users.owner.agent.delete(`/api/documents/${docId}`);
    expect(await prisma.documentShare.count()).toBe(0);
    expect((await users.editor.agent.get('/api/documents?scope=shared')).body.documents).toEqual([]);
  });

  it('sharing relationships persist in the database', async () => {
    const rows = await prisma.documentShare.findMany({ where: { documentId: docId }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => [r.userId, r.role])).toEqual([
      [users.editor.id, 'EDITOR'],
      [users.viewer.id, 'VIEWER'],
    ]);
  });
});
