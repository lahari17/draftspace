import { inflateRawSync } from 'node:zlib';
import { AppError } from '../lib/AppError.js';

export type ImportFormat = 'txt' | 'md' | 'docx';

/**
 * 4 MB. Vercel Functions reject request bodies over 4.5 MB before the app sees them, so the file
 * plus multipart framing must stay below that; this leaves ~0.5 MB of headroom.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = `${MAX_UPLOAD_BYTES / (1024 * 1024)} MB`;
/** Vercel's request body limit for Functions (Hobby and Pro default). */
export const PLATFORM_BODY_LIMIT_BYTES = 4.5 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.docx'] as const;

const EXTENSION_FORMATS: Record<string, ImportFormat> = {
  '.txt': 'txt',
  '.text': 'txt',
  '.md': 'md',
  '.markdown': 'md',
  '.docx': 'docx',
};

// Browsers report MIME types inconsistently (Windows often sends "" or application/octet-stream for
// .md), so the MIME type is only used to reject clearly contradictory uploads; the file's actual
// bytes are verified below regardless.
const ALLOWED_MIME: Record<ImportFormat, string[]> = {
  txt: ['text/plain', 'application/octet-stream', ''],
  md: ['text/markdown', 'text/x-markdown', 'text/plain', 'application/octet-stream', ''],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream',
    '',
  ],
};

// .docx is a ZIP archive. Limits on the whole archive, enforced on actual decompressed bytes.
export const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 2000;

export const unsupportedType = () =>
  new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Unsupported file type. Upload a .txt, .md or .docx file.');
const invalidFile = (message: string) => new AppError(422, 'INVALID_FILE', message);

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot === -1 ? '' : filename.slice(dot).toLowerCase();
}

/** Determines the import format from the file name and checks the reported MIME type is plausible. */
export function detectFormat(filename: string, mimeType: string): ImportFormat {
  const format = EXTENSION_FORMATS[extensionOf(filename)];
  if (!format) throw unsupportedType();
  const mime = (mimeType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!ALLOWED_MIME[format].includes(mime)) throw unsupportedType();
  return format;
}

/** Decodes a text upload as strict UTF-8 (BOM removed). Rejects binary data. */
export function decodeText(buffer: Buffer): string {
  if (buffer.includes(0)) {
    throw invalidFile('This file contains binary data and is not a text file.');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buffer);
  } catch {
    throw invalidFile('This file is not valid UTF-8 text. Save it with UTF-8 encoding and try again.');
  }
}

const notDocx = () => invalidFile('This file could not be read as a Word (.docx) document.');
const tooLarge = () => invalidFile('This document is too large to import once decompressed.');

interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  localHeaderOffset: number;
}

/**
 * Verifies a .docx upload is a ZIP archive within safe size limits, before mammoth reads it.
 *
 * 1. Reads the central directory: entry count, declared sizes and the presence of
 *    word/document.xml (a cheap early rejection).
 * 2. Actually decompresses every entry with a hard output cap shared across the whole archive.
 *    The declared sizes are never trusted for this, so an archive that understates them is
 *    still stopped at the limit. Entries are located exactly as mammoth's ZIP reader (jszip) locates them
 *    (central directory offset and compressed size, local header name/extra lengths), so the bytes
 *    bounded here are the bytes mammoth will inflate.
 */
export function assertSafeDocx(buffer: Buffer): void {
  const entries = readCentralDirectory(buffer);
  let remaining = MAX_UNCOMPRESSED_BYTES;
  for (const entry of entries) {
    remaining -= inflatedSize(buffer, entry, remaining);
  }
}

/** Decompresses one entry, refusing to produce more than `budget` bytes. Returns the actual size. */
function inflatedSize(buffer: Buffer, entry: ZipEntry, budget: number): number {
  if (entry.flags & 0x1) throw notDocx(); // encrypted
  const local = entry.localHeaderOffset;
  if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) throw notDocx();
  const dataStart = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) throw notDocx();
  const data = buffer.subarray(dataStart, dataEnd);

  if (entry.method === 0) {
    // Stored (no compression).
    if (data.length > budget) throw tooLarge();
    return data.length;
  }
  if (entry.method !== 8) throw notDocx(); // only stored and deflate are valid in .docx

  let size: number;
  try {
    // maxOutputLength makes zlib stop and throw as soon as the output would exceed the budget, so at most
    // `budget` bytes are ever allocated, whatever the archive claims.
    size = inflateRawSync(data, { maxOutputLength: Math.max(budget, 1) }).length;
  } catch (err) {
    if (err instanceof RangeError || (err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge();
    throw notDocx(); // corrupt deflate stream
  }
  if (size > budget) throw tooLarge();
  return size;
}

function readCentralDirectory(buffer: Buffer): ZipEntry[] {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) throw notDocx();

  // Locate the End Of Central Directory record (it may be followed by a comment of up to 64 KB).
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw notDocx();

  const entries = buffer.readUInt16LE(eocd + 10);
  const dirOffset = buffer.readUInt32LE(eocd + 16);
  if (entries === 0xffff || dirOffset === 0xffffffff) throw notDocx(); // ZIP64: not used by Word for small files
  if (entries > MAX_ZIP_ENTRIES) throw invalidFile('This document contains too many parts to import.');

  const result: ZipEntry[] = [];
  let offset = dirOffset;
  let declaredTotal = 0;
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw notDocx();
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    if ([compressedSize, uncompressedSize, localHeaderOffset].includes(0xffffffff)) throw notDocx(); // ZIP64
    declaredTotal += uncompressedSize;
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    result.push({
      name: buffer.toString('utf8', offset + 46, offset + 46 + nameLength),
      flags: buffer.readUInt16LE(offset + 8),
      method: buffer.readUInt16LE(offset + 10),
      compressedSize,
      localHeaderOffset,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  if (declaredTotal > MAX_UNCOMPRESSED_BYTES) throw tooLarge();
  if (!result.some((e) => e.name === 'word/document.xml')) throw notDocx();
  return result;
}
