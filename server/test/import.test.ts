import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { MAX_UPLOAD_BYTES, PLATFORM_BODY_LIMIT_BYTES } from '../src/imports/fileValidation.js';
import { buildDocx, buildPlainZip, buildZipBomb } from './fixtures/docx.js';
import { TEST_ORIGIN, createUser, prisma, resetDatabase, signIn } from './helpers.js';

type Agent = Awaited<ReturnType<typeof signIn>>;
type Json = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string }[]; content?: Json[] };

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const app = createApp();
let alice: Agent;
let docx: Buffer;
let docxWithTable: Buffer;

beforeAll(async () => {
  docx = await buildDocx();
  docxWithTable = await buildDocx({ withTable: true });
});

beforeEach(async () => {
  await resetDatabase();
  await createUser('alice@example.com', 'Alice');
  alice = await signIn(app, 'alice@example.com');
});

function upload(agent: Agent, content: Buffer | string, filename: string, contentType = 'text/plain', title?: string) {
  const req = agent.post('/api/documents/import');
  if (title !== undefined) req.field('title', title);
  return req.attach('file', Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'), { filename, contentType });
}

const types = (doc: Json) => (doc.content ?? []).map((n) => n.type);
const allText = (n: Json): string => (n.text ?? '') + (n.content ?? []).map(allText).join('');
const marksOf = (doc: Json) => {
  const found = new Set<string>();
  const walk = (n: Json) => {
    n.marks?.forEach((m) => found.add(m.type));
    n.content?.forEach(walk);
  };
  walk(doc);
  return [...found].sort();
};

describe('importing .txt', () => {
  it('creates a document: blank lines separate paragraphs, single newlines become line breaks', async () => {
    const res = await upload(alice, 'Meeting notes\r\nLine two\r\n\r\n\r\nSecond paragraph — café ☕\n', 'notes.txt');
    expect(res.status).toBe(201);
    expect(res.body.notes).toEqual([]);
    const doc = res.body.document;
    expect(doc).toMatchObject({ title: 'notes', version: 1, myRole: 'owner' });
    expect(types(doc.content)).toEqual(['paragraph', 'paragraph']);
    expect(doc.content.content[0].content.map((n: Json) => n.type)).toEqual(['text', 'hardBreak', 'text']);
    expect(allText(doc.content)).toBe('Meeting notesLine twoSecond paragraph — café ☕');
  });

  it('accepts UTF-8 with a byte-order mark', async () => {
    const res = await upload(alice, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Hello')]), 'bom.txt');
    expect(res.status).toBe(201);
    expect(allText(res.body.document.content)).toBe('Hello');
  });

  it('is persisted and listed like any other owned document', async () => {
    const res = await upload(alice, 'Persist me', 'persist.txt');
    const reopened = await alice.get(`/api/documents/${res.body.document.id}`);
    expect(reopened.body.document.content).toEqual(res.body.document.content);
    const list = await alice.get('/api/documents');
    expect(list.body.documents.map((d: { title: string }) => d.title)).toEqual(['persist']);
  });

  it('uses the title field when provided (e.g. non-ASCII file names)', async () => {
    const res = await upload(alice, 'x', 'file.txt', 'text/plain', '  Résumé 2026 ');
    expect(res.body.document.title).toBe('Résumé 2026');
  });
});

describe('importing .md', () => {
  it('converts headings, emphasis and lists', async () => {
    const md = ['# Title', '', 'Some **bold**, *italic* and ~~struck~~ text.', '', '## Tasks', '', '- one', '- two', '', '1. first', '2. second', ''].join('\n');
    const res = await upload(alice, md, 'plan.md', 'text/markdown');
    expect(res.status).toBe(201);
    const content = res.body.document.content as Json;
    expect(types(content)).toEqual(['heading', 'paragraph', 'heading', 'bulletList', 'orderedList']);
    expect(content.content![0]!.attrs!.level).toBe(1);
    expect(content.content![2]!.attrs!.level).toBe(2);
    expect(marksOf(content)).toEqual(['bold', 'italic', 'strike']);
    expect(res.body.document.title).toBe('plan');
  });

  it('treats raw HTML as text and never imports it as markup', async () => {
    const md = 'Hello <script>alert(1)</script> <img src=x onerror=alert(2)>\n\n<div onclick="x()">block</div>';
    const res = await upload(alice, md, 'raw.md', '');
    expect(res.status).toBe(201);
    const json = JSON.stringify(res.body.document.content);
    expect(allText(res.body.document.content)).toContain('<script>alert(1)</script>');
    expect(json).not.toMatch(/"type":"(script|image|img|div)"/);
    expect(json).not.toContain('onerror"');
  });

  it('reports content that cannot be represented', async () => {
    const md = '[link](https://example.com) ![pic](https://example.com/a.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n#### Deep heading';
    const res = await upload(alice, md, 'extras.md', 'text/markdown');
    expect(res.status).toBe(201);
    expect(res.body.notes).toEqual([
      'Images were not imported.',
      'Tables were imported as plain text.',
      'Links were imported as plain text.',
      'Headings below level 3 were imported as normal text.',
    ]);
    expect(marksOf(res.body.document.content)).not.toContain('link');
    expect(allText(res.body.document.content)).toContain('link');
  });
});

describe('importing .docx', () => {
  it('converts headings, bold/italic/underline, and bulleted and numbered lists', async () => {
    const res = await upload(alice, docx, 'Quarterly Report.docx', DOCX_MIME);
    expect(res.status).toBe(201);
    const content = res.body.document.content as Json;
    expect(types(content)).toEqual(['heading', 'paragraph', 'bulletList', 'orderedList']);
    expect(content.content![0]!.attrs!.level).toBe(1);
    expect(allText(content.content![0]!)).toBe('Quarterly Report');
    expect(marksOf(content)).toEqual(['bold', 'italic', 'underline']);
    expect(content.content![2]!.content).toHaveLength(2);
    expect(allText(content.content![3]!)).toBe('Step oneStep two');
    expect(res.body.document.title).toBe('Quarterly Report');
    expect(res.body.notes).toEqual([]);
  });

  it('notes that tables become plain text', async () => {
    const res = await upload(alice, docxWithTable, 'table.docx', DOCX_MIME);
    expect(res.status).toBe(201);
    expect(res.body.notes).toContain('Tables were imported as plain text.');
    expect(allText(res.body.document.content)).toContain('Cell A');
  });

  it('accepts .docx uploads reported as application/octet-stream', async () => {
    expect((await upload(alice, docx, 'report.docx', 'application/octet-stream')).status).toBe(201);
  });
});

describe('rejecting invalid uploads', () => {
  async function expectRejected(res: request.Response, status: number, code: string) {
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(await prisma.document.count()).toBe(0);
  }

  it('unsupported extensions → 400', async () => {
    await expectRejected(await upload(alice, '%PDF-1.7', 'report.pdf', 'application/pdf'), 400, 'UNSUPPORTED_FILE_TYPE');
    await expectRejected(await upload(alice, 'x', 'noextension', 'text/plain'), 400, 'UNSUPPORTED_FILE_TYPE');
  });

  it('a MIME type that contradicts the extension → 400', async () => {
    await expectRejected(await upload(alice, 'hello', 'photo.txt', 'image/png'), 400, 'UNSUPPORTED_FILE_TYPE');
  });

  it('a non-ZIP file renamed to .docx → 422', async () => {
    await expectRejected(await upload(alice, 'MZ this is an exe', 'evil.docx', DOCX_MIME), 422, 'INVALID_FILE');
  });

  it('a ZIP that is not a Word document → 422', async () => {
    await expectRejected(await upload(alice, await buildPlainZip(), 'archive.docx', DOCX_MIME), 422, 'INVALID_FILE');
  });

  it('a ZIP that would expand beyond the safety limit → 422', async () => {
    const bomb = await buildZipBomb(60);
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024);
    await expectRejected(await upload(alice, bomb, 'bomb.docx', DOCX_MIME), 422, 'INVALID_FILE');
  });

  it('binary data or invalid UTF-8 in a text file → 422', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    await expectRejected(await upload(alice, png, 'image.txt'), 422, 'INVALID_FILE');
    await expectRejected(await upload(alice, Buffer.from([0x48, 0x69, 0xc3, 0x28]), 'latin.md', 'text/markdown'), 422, 'INVALID_FILE');
  });

  it('an empty file → 422, and a file with no text → 422', async () => {
    await expectRejected(await upload(alice, Buffer.alloc(0), 'empty.txt'), 422, 'EMPTY_FILE');
    await expectRejected(await upload(alice, '   \n\n  \t\n', 'blank.md', 'text/markdown'), 422, 'EMPTY_DOCUMENT');
  });

  it('files over 4 MB → 413 with the limit in the message', async () => {
    const big = Buffer.alloc(MAX_UPLOAD_BYTES + 1, 'a');
    const res = await upload(alice, big, 'big.txt');
    await expectRejected(res, 413, 'FILE_TOO_LARGE');
    expect(res.body.error.message).toContain('4 MB');
  });

  it('a maximum-size upload, multipart framing included, fits under Vercel’s 4.5 MB body limit', () => {
    expect(MAX_UPLOAD_BYTES).toBe(4 * 1024 * 1024);
    // Generous allowance for the boundary, part headers, a long file name and the title field.
    const MULTIPART_OVERHEAD = 16 * 1024;
    expect(MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD).toBeLessThan(PLATFORM_BODY_LIMIT_BYTES);
  });

  it('no file, the wrong field name, or more than one file → 400', async () => {
    await expectRejected(await alice.post('/api/documents/import').field('title', 'x'), 400, 'NO_FILE');
    await expectRejected(await alice.post('/api/documents/import').send({ title: 'json' }), 400, 'NO_FILE');
    await expectRejected(
      await alice.post('/api/documents/import').attach('upload', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' }),
      400,
      'BAD_UPLOAD',
    );
    await expectRejected(
      await alice
        .post('/api/documents/import')
        .attach('file', Buffer.from('a'), { filename: 'a.txt', contentType: 'text/plain' })
        .attach('file', Buffer.from('b'), { filename: 'b.txt', contentType: 'text/plain' }),
      400,
      'BAD_UPLOAD',
    );
  });

  it('requires authentication and a same-origin request', async () => {
    const anon = await request(app)
      .post('/api/documents/import')
      .attach('file', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(anon.status).toBe(401);

    const crossSite = await alice
      .post('/api/documents/import')
      .set('Origin', 'https://evil.example')
      .attach('file', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(crossSite.status).toBe(403);
    alice.set('Origin', TEST_ORIGIN);
    expect(await prisma.document.count()).toBe(0);
  });
});
