import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertSafeDocx, MAX_UNCOMPRESSED_BYTES } from '../src/imports/fileValidation.js';
import { createSandboxWindow, htmlToContent } from '../src/imports/htmlToContent.js';
import { buildDocx, buildEntityExpansionDocx, buildZipBomb, understateSizes } from './fixtures/docx.js';

const allText = (n: { text?: string; content?: unknown[] }): string =>
  (n.text ?? '') + ((n.content ?? []) as { text?: string }[]).map(allText).join('');

describe('ZIP decompression limits (actual bytes, not declared metadata)', () => {
  it('accepts a normal Word document', async () => {
    const docx = await buildDocx({ withTable: true });
    expect(() => assertSafeDocx(docx)).not.toThrow();
  });

  it('rejects an archive that understates its uncompressed size', async () => {
    const bomb = await buildZipBomb(60); // really expands to 60 MB
    const lying = understateSizes(bomb, 1024); // ...but claims 1 KB per entry
    // The declared metadata alone would pass: total declared size is tiny.
    expect(lying.length).toBeLessThan(5 * 1024 * 1024);
    expect(() => assertSafeDocx(lying)).toThrow(expect.objectContaining({ status: 422, code: 'INVALID_FILE' }));
    expect(() => assertSafeDocx(lying)).toThrow(/too large to import once decompressed/);
  });

  it('applies the limit across all entries combined', async () => {
    // Two entries of 30 MB each: individually under 50 MB, together over it, and both understated.
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document/>');
    zip.file('word/media/a.bin', Buffer.alloc(30 * 1024 * 1024));
    zip.file('word/media/b.bin', Buffer.alloc(30 * 1024 * 1024, 1));
    const lying = understateSizes(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    expect(30 * 1024 * 1024).toBeLessThan(MAX_UNCOMPRESSED_BYTES);
    expect(() => assertSafeDocx(lying)).toThrow(/too large/);
  });

  it('rejects a corrupt deflate stream', async () => {
    const good = await buildDocx();
    const corrupt = Buffer.from(good);
    // Overwrite the start of the first entry's compressed data (after its 30-byte header and name).
    const dataStart = 30 + corrupt.readUInt16LE(26) + corrupt.readUInt16LE(28);
    corrupt.fill(0xff, dataStart, dataStart + 16);
    expect(() => assertSafeDocx(corrupt)).toThrow(/could not be read as a Word/);
  });

  it('rejects encrypted entries and unknown compression methods', async () => {
    const good = await buildDocx();
    const centralDir = good.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const encrypted = Buffer.from(good);
    encrypted.writeUInt16LE(encrypted.readUInt16LE(centralDir + 8) | 0x1, centralDir + 8);
    expect(() => assertSafeDocx(encrypted)).toThrow(/could not be read/);
    const bzip = Buffer.from(good);
    bzip.writeUInt16LE(12, centralDir + 10);
    expect(() => assertSafeDocx(bzip)).toThrow(/could not be read/);
  });
});

describe('XML entity expansion in .docx', () => {
  it('does not expand DTD entities (billion laughs)', async () => {
    const { convertDocx } = await import('../src/imports/converters.js');
    const started = Date.now();
    await expect(convertDocx(await buildEntityExpansionDocx())).rejects.toMatchObject({ status: 422 });
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('HTML conversion sandbox', () => {
  // A local server stands in for any external host: every request the parser makes is recorded.
  let server: http.Server;
  let origin: string;
  const hits: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits.push(req.url ?? '');
      res.setHeader('Content-Type', req.url?.endsWith('.css') ? 'text/css' : 'text/javascript');
      res.end(req.url?.endsWith('.css') ? 'p { color: red }' : '');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(() => {
    hits.length = 0;
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

  it('the recording server works (positive control)', async () => {
    await fetch(`${origin}/control`);
    expect(hits).toEqual(['/control']);
  });

  // DOMParser documents never run scripts, so this guards the parsing approach (e.g. against switching
  // to innerHTML on a live document); the settings test below guards the configuration itself.
  it('never executes scripts or event handlers', async () => {
    const content = htmlToContent(
      `<p>Safe</p>
       <script>document.body.innerHTML = '<p>INJECTED</p>'; fetch('${origin}/inline-script');</script>
       <img src="x" onerror="fetch('${origin}/onerror')">
       <svg><script>fetch('${origin}/svg-script')</script></svg>
       <div onclick="x()" onmouseover="fetch('${origin}/handler')">Div text</div>
       <a href="javascript:fetch('${origin}/js-url')">Link</a>`,
    );
    await settle();
    expect(hits).toEqual([]);
    const text = allText(content);
    expect(text).toContain('Safe');
    expect(text).not.toContain('INJECTED');
    expect(JSON.stringify(content)).not.toMatch(/onerror|onclick|onmouseover|javascript:|script/i);
  });

  it('never loads external resources or navigates', async () => {
    htmlToContent(
      `<script src="${origin}/script.js"></script>
       <script type="module" src="${origin}/module.js"></script>
       <link rel="stylesheet" href="${origin}/style.css">
       <link rel="preload" as="script" href="${origin}/preload.js">
       <link rel="modulepreload" href="${origin}/modulepreload.js">
       <style>@import url("${origin}/import.css"); p { background: url("${origin}/bg.png") }</style>
       <img src="${origin}/image.png" srcset="${origin}/image2.png 2x">
       <iframe src="${origin}/frame.html"></iframe>
       <object data="${origin}/object.bin"></object>
       <embed src="${origin}/embed.bin">
       <video src="${origin}/video.mp4" poster="${origin}/poster.png"><source src="${origin}/source.mp4"></video>
       <audio src="${origin}/audio.mp3"></audio>
       <meta http-equiv="refresh" content="0;url=${origin}/refresh">
       <base href="${origin}/base/">
       <form action="${origin}/form"><input type="image" src="${origin}/input.png"></form>
       <p style="background:url(${origin}/inline-style.png)">Text</p>`,
    );
    await settle();
    expect(hits).toEqual([]);
  });

  it('pins the sandbox settings and refuses requests made from inside the window', async () => {
    const window = createSandboxWindow();
    try {
      const { settings } = window.happyDOM;
      expect(settings.enableJavaScriptEvaluation).toBe(false);
      expect(settings.disableJavaScriptFileLoading).toBe(true);
      expect(settings.enableCSSFileLoading).toBe(false);
      expect(settings.enableImageFileLoading).toBe(false);
      expect(settings.enableIframePageLoading).toBe(false);
      expect(settings.navigation).toMatchObject({
        disableMainFrameNavigation: true,
        disableChildFrameNavigation: true,
        disableChildPageNavigation: true,
      });

      // Even a direct fetch or synchronous XHR from the window is answered by the interceptor.
      const res = await window.fetch(`${origin}/direct-fetch`);
      expect(res.status).toBe(403);
      const xhr = new window.XMLHttpRequest();
      xhr.open('GET', `${origin}/sync-xhr`, false);
      xhr.send();
      expect(xhr.status).toBe(403);
      expect(hits).toEqual([]);
    } finally {
      await window.happyDOM.close();
    }
  });
});
