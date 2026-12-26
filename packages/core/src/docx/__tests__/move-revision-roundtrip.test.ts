import { describe, expect, test } from 'bun:test';
import JSZip from 'jszip';
import { parseDocx } from '../parser';
import { repackDocx } from '../rezip';
import { toProseDoc } from '../../prosemirror/conversion/toProseDoc';
import { fromProseDoc } from '../../prosemirror/conversion/fromProseDoc';
import { serializeDocument } from '../serializer/documentSerializer';
import type { Paragraph } from '../../types/document';

// T31 (issue #183): move-revision round trip.
//
// Word writes a block move as an inline pair — `<w:moveFromRangeStart/> …
// <w:moveFrom>…</w:moveFrom> … <w:moveFromRangeEnd/>` at the source and the
// matching `moveTo` trio at the destination — plus optional paragraph-mark
// markers `<w:pPr><w:rPr><w:moveFrom/>` / `<w:moveTo/>`. The parser has always
// read all six, and the serializer always wrote them, but the four range
// markers had no ProseMirror representation, so `toProseDoc` dropped them and a
// save silently lost the move anchors (they came back as bare del/ins).
//
// The `toProseDoc → fromProseDoc` test below is the regression pin: on main
// before this change the second paragraph came back with zero move-range
// markers (the conversion dropped them) and `pPrMoveFrom`/`pPrMoveTo` were
// never parsed at all, so both assertions failed.

const DOC_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr>
        <w:rPr>
          <w:moveFrom w:id="201" w:author="Alice" w:date="2024-01-02T03:04:05Z"/>
        </w:rPr>
      </w:pPr>
      <w:moveFromRangeStart w:id="1" w:name="move1" w:author="Alice" w:date="2024-01-02T03:04:05Z"/>
      <w:moveFrom w:id="202" w:author="Alice" w:date="2024-01-02T03:04:05Z"><w:r><w:delText>Moved text</w:delText></w:r></w:moveFrom>
      <w:moveFromRangeEnd w:id="1"/>
      <w:r><w:t> tail</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr>
        <w:rPr>
          <w:moveTo w:id="203" w:author="Alice" w:date="2024-01-02T03:04:05Z"/>
        </w:rPr>
      </w:pPr>
      <w:moveToRangeStart w:id="1" w:name="move1" w:author="Alice" w:date="2024-01-02T03:04:05Z"/>
      <w:r><w:t>Head </w:t></w:r>
      <w:moveTo w:id="204" w:author="Alice" w:date="2024-01-02T03:04:05Z"><w:r><w:t>Moved text</w:t></w:r></w:moveTo>
      <w:moveToRangeEnd w:id="1"/>
    </w:p>
  </w:body>
</w:document>`;

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

async function buildFixtureDocx(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.folder('_rels')!.file('.rels', RELS);
  zip.folder('word')!.file('document.xml', DOC_XML);
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function readDocumentXml(buf: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  return zip.file('word/document.xml')!.async('text');
}

async function parsedParagraphs(): Promise<Paragraph[]> {
  const doc = await parseDocx(await buildFixtureDocx());
  return doc.package.document.content.filter((b): b is Paragraph => b.type === 'paragraph');
}

describe('T31: move-revision round trip', () => {
  test('parser surfaces the four range markers and both pPr move markers', async () => {
    const paras = await parsedParagraphs();
    expect(paras).toHaveLength(2);

    const p1Types = paras[0]!.content.map((c) => c.type);
    expect(p1Types).toContain('moveFromRangeStart');
    expect(p1Types).toContain('moveFrom');
    expect(p1Types).toContain('moveFromRangeEnd');
    const fromStart = paras[0]!.content.find((c) => c.type === 'moveFromRangeStart');
    expect(fromStart).toMatchObject({ type: 'moveFromRangeStart', id: 1, name: 'move1' });

    const p2Types = paras[1]!.content.map((c) => c.type);
    expect(p2Types).toContain('moveToRangeStart');
    expect(p2Types).toContain('moveTo');
    expect(p2Types).toContain('moveToRangeEnd');

    expect(paras[0]!.pPrMoveFrom).toMatchObject({ id: 201, author: 'Alice' });
    expect(paras[0]!.pPrMoveFrom!.date).toBe('2024-01-02T03:04:05Z');
    expect(paras[1]!.pPrMoveTo).toMatchObject({ id: 203, author: 'Alice' });
  });

  test('toProseDoc records the anchors as paragraph attrs with text offsets', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const pmDoc = toProseDoc(doc);
    const p1 = pmDoc.maybeChild(0);
    const p2 = pmDoc.maybeChild(1);

    // "Moved text" is 10 characters long, so the end marker sits at offset 10.
    expect(p1?.attrs.moveRangeMarkers).toEqual([
      { kind: 'moveFromRangeStart', id: 1, name: 'move1', at: 0 },
      { kind: 'moveFromRangeEnd', id: 1, at: 10 },
    ]);
    // "Head " is 5 characters, then the moveTo content (10) closes the range.
    expect(p2?.attrs.moveRangeMarkers).toEqual([
      { kind: 'moveToRangeStart', id: 1, name: 'move1', at: 0 },
      { kind: 'moveToRangeEnd', id: 1, at: 15 },
    ]);

    expect(p1?.attrs.pPrMoveFrom).toMatchObject({ revisionId: 201, author: 'Alice' });
    expect(p2?.attrs.pPrMoveTo).toMatchObject({ revisionId: 203, author: 'Alice' });
  });

  test('Document → PM → Document keeps the markers in order with ids and names', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const back = fromProseDoc(toProseDoc(doc), doc);
    const paras = back.package.document.content.filter(
      (b): b is Paragraph => b.type === 'paragraph'
    );

    const p1Types = paras[0]!.content.map((c) => c.type);
    expect(p1Types).toEqual(['moveFromRangeStart', 'moveFrom', 'moveFromRangeEnd', 'run']);
    expect(paras[0]!.content[0]).toMatchObject({
      type: 'moveFromRangeStart',
      id: 1,
      name: 'move1',
    });
    expect(paras[0]!.content[1]).toMatchObject({ type: 'moveFrom', info: { id: 202 } });
    expect(paras[0]!.content[2]).toMatchObject({ type: 'moveFromRangeEnd', id: 1 });
    // The paragraph-mark move marker survives with its triple.
    expect(paras[0]!.pPrMoveFrom).toMatchObject({ id: 201, author: 'Alice' });

    const p2Types = paras[1]!.content.map((c) => c.type);
    expect(p2Types).toEqual(['moveToRangeStart', 'run', 'moveTo', 'moveToRangeEnd']);
    expect(paras[1]!.content[0]).toMatchObject({ type: 'moveToRangeStart', id: 1, name: 'move1' });
    expect(paras[1]!.content[2]).toMatchObject({ type: 'moveTo', info: { id: 204 } });
    expect(paras[1]!.content[3]).toMatchObject({ type: 'moveToRangeEnd', id: 1 });
    expect(paras[1]!.pPrMoveTo).toMatchObject({ id: 203, author: 'Alice' });
  });

  test('serializer re-emits move anchors and paragraph-mark move markers', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));

    // Range markers are back, in source order, around their move wrapper.
    expect(xml).toMatch(
      /<w:moveFromRangeStart w:id="1" w:name="move1"\/><w:moveFrom w:id="202"[^>]*>.*?<\/w:moveFrom><w:moveFromRangeEnd w:id="1"\/>/s
    );
    expect(xml).toMatch(
      /<w:moveToRangeStart w:id="1" w:name="move1"\/><w:r><w:t[^>]*>Head <\/w:t><\/w:r><w:moveTo w:id="204"[^>]*>.*?<\/w:moveTo><w:moveToRangeEnd w:id="1"\/>/s
    );
    // Paragraph-mark move markers ride inside w:pPr/w:rPr, first per schema.
    expect(xml).toContain('<w:moveFrom w:id="201" w:author="Alice"');
    expect(xml).toContain('<w:moveTo w:id="203" w:author="Alice"');
    expect(xml).toMatch(/<w:pPr><w:rPr><w:moveTo w:id="203"[^/]*\/><\/w:rPr><\/w:pPr>/s);
  });

  test('headless repackDocx keeps the range markers (no editor involved)', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const xml = await readDocumentXml(await repackDocx(doc));
    expect(xml).toContain('<w:moveFromRangeStart w:id="1" w:name="move1"');
    expect(xml).toContain('<w:moveFromRangeEnd w:id="1"');
    expect(xml).toContain('<w:moveToRangeStart w:id="1" w:name="move1"');
    expect(xml).toContain('<w:moveToRangeEnd w:id="1"');
    expect(xml).toContain('<w:moveFrom w:id="201"');
    expect(xml).toContain('<w:moveTo w:id="203"');
  });

  test('untrusted marker names are XML-escaped on save', async () => {
    // `w:name` on a `CT_MoveBookmark` is attacker-controlled in an untrusted
    // DOCX — the serializer must escape it rather than splice it into markup.
    const doc = await parseDocx(await buildFixtureDocx());
    const paras = doc.package.document.content.filter(
      (b): b is Paragraph => b.type === 'paragraph'
    );
    const start = paras[0]!.content.find((c) => c.type === 'moveFromRangeStart');
    if (!start || start.type !== 'moveFromRangeStart') throw new Error('fixture lost its marker');
    start.name = 'x"/><w:evil attr="1';

    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));
    expect(xml).not.toContain('<w:evil');
    expect(xml).toContain('w:name="x&quot;/&gt;&lt;w:evil attr=&quot;1"');
  });
});
