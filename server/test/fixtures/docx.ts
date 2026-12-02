import JSZip from 'jszip';

/**
 * Builds a small but real .docx (WordprocessingML) package in memory for import tests:
 * a Heading 1, a paragraph with bold/italic/underline runs, a bulleted list, a numbered list,
 * and optionally a table.
 */
export async function buildDocx({ withTable = false } = {}): Promise<Buffer> {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const run = (text: string, props = '') =>
    `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
  const listItem = (numId: number, text: string) =>
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>${run(text)}</w:p>`;
  const table = withTable
    ? `<w:tbl><w:tr><w:tc><w:p>${run('Cell A')}</w:p></w:tc><w:tc><w:p>${run('Cell B')}</w:p></w:tc></w:tr></w:tbl>`
    : '';

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('Quarterly Report')}</w:p>
  <w:p>${run('Plain, ')}${run('bold', '<w:b/>')}${run(', ')}${run('italic', '<w:i/>')}${run(' and ')}${run('underlined', '<w:u w:val="single"/>')}${run('.')}</w:p>
  ${listItem(1, 'First bullet')}${listItem(1, 'Second bullet')}
  ${listItem(2, 'Step one')}${listItem(2, 'Step two')}
  ${table}
</w:body></w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`;

  const abstractNum = (id: number, fmt: string) =>
    `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:numFmt w:val="${fmt}"/></w:lvl></w:abstractNum>`;
  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>${abstractNum(0, 'bullet')}${abstractNum(1, 'decimal')}
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`,
  );
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', stylesXml);
  zip.file('word/numbering.xml', numberingXml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** A ZIP archive whose contents expand to `megabytes` MB (highly compressible zeros). */
export async function buildZipBomb(megabytes: number): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('word/document.xml', '<w:document/>');
  zip.file('word/media/padding.bin', Buffer.alloc(megabytes * 1024 * 1024));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}

/**
 * Rewrites every declared uncompressed size (central directory and local headers) to `declared`
 * bytes, leaving the compressed data untouched: an archive that lies about how much it expands.
 */
export function understateSizes(zip: Buffer, declared = 1024): Buffer {
  const out = Buffer.from(zip);
  for (let i = 0; i <= out.length - 4; i++) {
    const sig = out.readUInt32LE(i);
    if (sig === 0x04034b50) out.writeUInt32LE(declared, i + 22); // local file header
    else if (sig === 0x02014b50) out.writeUInt32LE(declared, i + 24); // central directory entry
  }
  return out;
}

/** A docx whose document.xml uses nested DTD entities ("billion laughs"). */
export async function buildEntityExpansionDocx(): Promise<Buffer> {
  let entities = '<!ENTITY l0 "LOL">';
  for (let i = 1; i <= 9; i++) entities += `<!ENTITY l${i} "${`&l${i - 1};`.repeat(10)}">`;
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0"?><!DOCTYPE w:document [${entities}]>` +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>start &l9; end</w:t></w:r></w:p></w:body></w:document>',
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** A valid ZIP that is not a Word document (no word/document.xml). */
export async function buildPlainZip(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('notes.txt', 'hello');
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
