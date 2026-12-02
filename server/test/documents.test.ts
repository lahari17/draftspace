import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { WELCOME_CONTENT } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { editorSchema } from '../src/documents/editorSchema.js';
import { createUser, prisma, resetDatabase, signIn } from './helpers.js';

type Agent = Awaited<ReturnType<typeof signIn>>;

const app = createApp();
let alice: Agent;
let bob: Agent;
let aliceId: string;
let bobId: string;

beforeEach(async () => {
  await resetDatabase();
  aliceId = (await createUser('alice@example.com', 'Alice')).id;
  bobId = (await createUser('bob@example.com', 'Bob')).id;
  alice = await signIn(app, 'alice@example.com');
  bob = await signIn(app, 'bob@example.com');
});

async function createDoc(agent: Agent, title?: string) {
  const res = await agent.post('/api/documents').send(title === undefined ? {} : { title });
  expect(res.status).toBe(201);
  return res.body.document as { id: string; title: string; version: number; content: unknown };
}

describe('editor schema', () => {
  it('matches the client editor extension set (keep client/src/editor/extensions.ts in sync)', () => {
    expect(Object.keys(editorSchema.nodes).sort()).toEqual(
      [
        'blockquote',
        'bulletList',
        'codeBlock',
        'doc',
        'hardBreak',
        'heading',
        'horizontalRule',
        'listItem',
        'orderedList',
        'paragraph',
        'text',
      ].sort(),
    );
    expect(Object.keys(editorSchema.marks).sort()).toEqual(['bold', 'code', 'italic', 'strike', 'underline']);
  });
});

describe('authentication', () => {
  it.each([
    ['get', '/api/documents'],
    ['post', '/api/documents'],
    ['get', '/api/documents/00000000-0000-4000-8000-000000000000'],
    ['patch', '/api/documents/00000000-0000-4000-8000-000000000000'],
    ['delete', '/api/documents/00000000-0000-4000-8000-000000000000'],
  ] as const)('%s %s requires a session', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
  });
});

describe('creating documents', () => {
  it('creates an empty "Untitled document" by default', async () => {
    const doc = await createDoc(alice);
    expect(doc).toMatchObject({
      title: 'Untitled document',
      version: 1,
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      myRole: 'owner',
      owner: { id: aliceId, name: 'Alice' },
    });
  });

  it('accepts a title and trims it', async () => {
    expect((await createDoc(alice, '  Quarterly plan  ')).title).toBe('Quarterly plan');
  });

  it('rejects blank or overly long titles', async () => {
    expect((await alice.post('/api/documents').send({ title: '   ' })).status).toBe(400);
    expect((await alice.post('/api/documents').send({ title: 'x'.repeat(201) })).status).toBe(400);
  });
});

describe('listing documents', () => {
  it('lists only the caller\'s documents, most recently updated first, without content', async () => {
    const first = await createDoc(alice, 'First');
    const second = await createDoc(alice, 'Second');
    await createDoc(bob, 'Bob doc');
    await alice.patch(`/api/documents/${first.id}`).send({ title: 'First (renamed)' });

    const res = await alice.get('/api/documents');
    expect(res.status).toBe(200);
    expect(res.body.documents.map((d: { title: string }) => d.title)).toEqual(['First (renamed)', 'Second']);
    expect(res.body.documents[0]).not.toHaveProperty('content');
    expect(res.body.documents[0]).toMatchObject({ myRole: 'owner', owner: { name: 'Alice' } });
    expect(second.id).toBeDefined();
  });

  it('lists documents shared with the caller with their role', async () => {
    const doc = await createDoc(alice, 'Shared plan');
    await prisma.documentShare.create({ data: { documentId: doc.id, userId: bobId, role: 'VIEWER' } });

    const shared = await bob.get('/api/documents?scope=shared');
    expect(shared.body.documents).toHaveLength(1);
    expect(shared.body.documents[0]).toMatchObject({ title: 'Shared plan', myRole: 'viewer', owner: { name: 'Alice' } });
    expect((await bob.get('/api/documents')).body.documents).toHaveLength(0);
    expect((await alice.get('/api/documents?scope=shared')).body.documents).toHaveLength(0);
  });

  it('rejects an unknown scope', async () => {
    expect((await alice.get('/api/documents?scope=everything')).status).toBe(400);
  });
});

describe('reading documents', () => {
  it('returns content, version and role to the owner', async () => {
    const doc = await createDoc(alice, 'Mine');
    const res = await alice.get(`/api/documents/${doc.id}`);
    expect(res.status).toBe(200);
    expect(res.body.document).toMatchObject({ id: doc.id, title: 'Mine', version: 1, myRole: 'owner' });
  });

  it('returns 404 for documents the caller cannot access, unknown ids and malformed ids', async () => {
    const doc = await createDoc(alice);
    for (const path of [
      `/api/documents/${doc.id}`,
      '/api/documents/00000000-0000-4000-8000-000000000000',
      '/api/documents/not-a-uuid',
    ]) {
      const res = await bob.get(path);
      expect(res.status, path).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
  });
});

describe('saving content', () => {
  it('persists rich text (schema-normalized) and increments the version', async () => {
    const doc = await createDoc(alice);
    const save = await alice.patch(`/api/documents/${doc.id}`).send({ content: WELCOME_CONTENT, version: 1 });
    expect(save.status).toBe(200);
    expect(save.body.document.version).toBe(2);

    const reopened = await alice.get(`/api/documents/${doc.id}`);
    const stored = reopened.body.document.content;
    // Stored as the editor schema's canonical JSON (default attributes filled in), i.e. exactly what
    // the client editor's getJSON() produces for the same document.
    expect(stored).toEqual(ProseMirrorNode.fromJSON(editorSchema, WELCOME_CONTENT).toJSON());
    expect(reopened.body.document.version).toBe(2);

    // Formatting and structure survive.
    const json = JSON.stringify(stored);
    for (const mark of ['"bold"', '"italic"', '"underline"']) expect(json).toContain(mark);
    expect(stored.content.map((n: { type: string }) => n.type)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'bulletList',
      'orderedList',
    ]);
    expect(stored.content[0].attrs.level).toBe(1);

    // Normalization is stable: saving the stored JSON again round-trips exactly.
    await alice.patch(`/api/documents/${doc.id}`).send({ content: stored, version: 2 });
    expect((await alice.get(`/api/documents/${doc.id}`)).body.document.content).toEqual(stored);
  });

  it('drops attributes that are not part of the schema', async () => {
    const doc = await createDoc(alice);
    const content = {
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { onclick: 'alert(1)' }, content: [{ type: 'text', text: 'Hi' }] }],
    };
    expect((await alice.patch(`/api/documents/${doc.id}`).send({ content, version: 1 })).status).toBe(200);
    const stored = (await alice.get(`/api/documents/${doc.id}`)).body.document.content;
    expect(JSON.stringify(stored)).not.toContain('onclick');
  });

  it('updates updatedAt when content is saved', async () => {
    const doc = await createDoc(alice);
    const before = (await alice.get(`/api/documents/${doc.id}`)).body.document.updatedAt;
    await new Promise((r) => setTimeout(r, 20));
    await alice.patch(`/api/documents/${doc.id}`).send({ content: WELCOME_CONTENT, version: 1 });
    const after = (await alice.get(`/api/documents/${doc.id}`)).body.document.updatedAt;
    expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
  });

  it('rejects a save based on a stale version with 409 and keeps the newer content', async () => {
    const doc = await createDoc(alice);
    const newer = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Newer' }] }] };
    const stale = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Stale' }] }] };

    expect((await alice.patch(`/api/documents/${doc.id}`).send({ content: newer, version: 1 })).status).toBe(200);
    const conflict = await alice.patch(`/api/documents/${doc.id}`).send({ content: stale, version: 1 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toMatchObject({ code: 'VERSION_CONFLICT', details: { currentVersion: 2 } });

    expect((await alice.get(`/api/documents/${doc.id}`)).body.document.content).toEqual(newer);
  });

  it('requires a version when saving content', async () => {
    const doc = await createDoc(alice);
    const res = await alice.patch(`/api/documents/${doc.id}`).send({ content: WELCOME_CONTENT });
    expect(res.status).toBe(400);
  });

  it.each([
    ['an unknown node type', { type: 'doc', content: [{ type: 'image', attrs: { src: 'x' } }] }],
    ['a disabled mark (link)', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] }],
    ['invalid nesting', { type: 'doc', content: [{ type: 'text', text: 'loose text' }] }],
    ['a non-doc root', { type: 'paragraph' }],
    ['a non-object', 'hello'],
  ])('rejects %s', async (_label, content) => {
    const doc = await createDoc(alice);
    const res = await alice.patch(`/api/documents/${doc.id}`).send({ content, version: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CONTENT');
  });

  it('rejects content over 1 MB', async () => {
    const doc = await createDoc(alice);
    const big = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(1_100_000) }] }] };
    const res = await alice.patch(`/api/documents/${doc.id}`).send({ content: big, version: 1 });
    expect(res.status).toBe(413);
  });
});

describe('renaming', () => {
  it('renames without changing the content version', async () => {
    const doc = await createDoc(alice);
    const res = await alice.patch(`/api/documents/${doc.id}`).send({ title: '  Roadmap 2027 ' });
    expect(res.status).toBe(200);
    expect(res.body.document).toMatchObject({ title: 'Roadmap 2027', version: 1 });
    expect((await alice.get(`/api/documents/${doc.id}`)).body.document.title).toBe('Roadmap 2027');
  });

  it('rejects empty updates and blank titles', async () => {
    const doc = await createDoc(alice);
    expect((await alice.patch(`/api/documents/${doc.id}`).send({})).status).toBe(400);
    expect((await alice.patch(`/api/documents/${doc.id}`).send({ title: '' })).status).toBe(400);
  });
});

describe('roles', () => {
  it('lets an editor save and rename, and blocks a viewer with 403', async () => {
    const doc = await createDoc(alice);
    const share = await prisma.documentShare.create({ data: { documentId: doc.id, userId: bobId, role: 'VIEWER' } });

    expect((await bob.get(`/api/documents/${doc.id}`)).body.document.myRole).toBe('viewer');
    const blocked = await bob.patch(`/api/documents/${doc.id}`).send({ content: WELCOME_CONTENT, version: 1 });
    expect(blocked.status).toBe(403);
    expect((await bob.patch(`/api/documents/${doc.id}`).send({ title: 'Hijacked' })).status).toBe(403);

    await prisma.documentShare.update({
      where: { documentId_userId: { documentId: share.documentId, userId: bobId } },
      data: { role: 'EDITOR' },
    });
    expect((await bob.patch(`/api/documents/${doc.id}`).send({ content: WELCOME_CONTENT, version: 1 })).status).toBe(200);
    expect((await bob.patch(`/api/documents/${doc.id}`).send({ title: 'Edited by Bob' })).status).toBe(200);
  });
});

describe('deleting', () => {
  it('lets the owner delete a document', async () => {
    const doc = await createDoc(alice);
    expect((await alice.delete(`/api/documents/${doc.id}`)).status).toBe(204);
    expect((await alice.get(`/api/documents/${doc.id}`)).status).toBe(404);
  });

  it('forbids editors and hides the document from strangers', async () => {
    const doc = await createDoc(alice);
    expect((await bob.delete(`/api/documents/${doc.id}`)).status).toBe(404);
    await prisma.documentShare.create({ data: { documentId: doc.id, userId: bobId, role: 'EDITOR' } });
    expect((await bob.delete(`/api/documents/${doc.id}`)).status).toBe(403);
    expect(await prisma.document.count()).toBe(1);
  });
});
