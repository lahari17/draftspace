import mammoth from 'mammoth';
import { Marked } from 'marked';
import { AppError } from '../lib/AppError.js';
import { assertSafeDocx, decodeText, type ImportFormat } from './fileValidation.js';
import { htmlToContent } from './htmlToContent.js';

type JSONNode = { type: string; content?: JSONNode[]; text?: string; [key: string]: unknown };

export interface ConversionResult {
  content: JSONNode;
  /** Human-readable notes about content that could not be imported as-is. */
  notes: string[];
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Markdown may contain raw HTML. It is escaped (shown as literal text) rather than interpreted, so
// only HTML produced by the Markdown renderer itself is ever parsed.
const markdown = new Marked({
  gfm: true,
  async: false,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
  },
});

/** Plain text: blank lines separate paragraphs; single line breaks are kept as hard breaks. */
export function convertText(text: string): ConversionResult {
  const normalized = text.replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n[ \t]*\n+/).filter((b) => b.trim() !== '');
  const content: JSONNode[] = blocks.map((block) => {
    const lines = block.replace(/^\n+|\n+$/g, '').split('\n');
    const inline: JSONNode[] = [];
    lines.forEach((line, i) => {
      if (i > 0) inline.push({ type: 'hardBreak' });
      if (line !== '') inline.push({ type: 'text', text: line });
    });
    return { type: 'paragraph', content: inline };
  });
  return { content: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }, notes: [] };
}

/** Notes for elements in generated HTML that the editor schema cannot represent. */
function notesForHtml(html: string): string[] {
  const notes: string[] = [];
  if (/<img[\s>]/i.test(html)) notes.push('Images were not imported.');
  if (/<table[\s>]/i.test(html)) notes.push('Tables were imported as plain text.');
  if (/<a[\s>]/i.test(html)) notes.push('Links were imported as plain text.');
  if (/<h[4-6][\s>]/i.test(html)) notes.push('Headings below level 3 were imported as normal text.');
  return notes;
}

export function convertMarkdown(source: string): ConversionResult {
  const html = markdown.parse(source) as string;
  return { content: htmlToContent(html), notes: notesForHtml(html) };
}

export async function convertDocx(buffer: Buffer): Promise<ConversionResult> {
  assertSafeDocx(buffer);
  let html: string;
  try {
    const result = await mammoth.convertToHtml(
      { buffer },
      {
        // Keep underline (ignored by default) and treat the Word "Title" style as a top heading.
        styleMap: ['u => u', "p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"],
        // Do not read or embed images (they cannot be represented and would bloat the HTML).
        convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
      },
    );
    html = result.value;
  } catch {
    throw new AppError(422, 'INVALID_FILE', 'This file could not be read as a Word (.docx) document.');
  }
  return { content: htmlToContent(html), notes: notesForHtml(html) };
}

export async function convertUpload(format: ImportFormat, buffer: Buffer): Promise<ConversionResult> {
  switch (format) {
    case 'txt':
      return convertText(decodeText(buffer));
    case 'md':
      return convertMarkdown(decodeText(buffer));
    case 'docx':
      return convertDocx(buffer);
  }
}
