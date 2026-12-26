import { describe, expect, test } from 'bun:test';
import JSZip from 'jszip';
import { parseDocx } from '../parser';
import { repackDocx } from '../rezip';
import { toProseDoc } from '../../prosemirror/conversion/toProseDoc';
import { fromProseDoc } from '../../prosemirror/conversion/fromProseDoc';
import { serializeDocument } from '../serializer/documentSerializer';
import type { Paragraph } from '../../types/document';

// T33 (issue #185): customXml range revision round trip.
//
// `w:customXmlInsRangeStart/End` and its `Del`/`MoveFrom`/`MoveTo` variants
// (`EG_RangeMarkupElements`, wml.xsd:994-1001) are the range-width counterpart
// of a tracked custom-XML change: the start half is a `CT_TrackChange`
// (`w:id`, `w:author`, `w:date` — no `w:name`/`w:match`, those belong to
// `CT_MoveBookmark`), the end half a `CT_Markup` (`w:id` only).
//
// The design's Tier-3 fidelity bar is opaque preservation: the parser must at
// minimum round-trip them so saving does not strip a third party's tracking.
// Before this change the paragraph parser's switch had no case for any of the
// eight elements — they fell into `default: // Unknown element - skip`, so the
// markers vanished on parse and again on every save.

const DOC_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:customXmlInsRangeStart w:id="1" w:author="Alice" w:date="2024-01-02T03:04:05Z"/>
      <w:r><w:t>Inserted </w:t></w:r>
      <w:customXmlInsRangeEnd w:id="1"/>
      <w:r><w:t> tail</w:t></w:r>
    </w:p>
    <w:p>
      <w:customXmlDelRangeStart w:id="2" w:author="Bob"/>
      <w:r><w:t>Deleted</w:t></w:r>
      <w:customXmlDelRangeEnd w:id="2"/>
      <w:customXmlMoveFromRangeStart w:id="3" w:author="Carol" w:date="2025-05-06T07:08:09Z"/>
      <w:r><w:t>moved away</w:t></w:r>
      <w:customXmlMoveFromRangeEnd w:id="3"/>
      <w:customXmlMoveToRangeStart w:id="4" w:author="Carol"/>
      <w:r><w:t>moved here</w:t></w:r>
      <w:customXmlMoveToRangeEnd w:id="4"/>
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

async function buildFixtureDocx(docXml = DOC_XML): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.folder('_rels')!.file('.rels', RELS);
  zip.folder('word')!.file('document.xml', docXml);
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function readDocumentXml(buf: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  return zip.file('word/document.xml')!.async('text');
}

async function parsedParagraphs(docXml = DOC_XML): Promise<Paragraph[]> {
  const doc = await parseDocx(await buildFixtureDocx(docXml));
  return doc.package.document.content.filter((b): b is Paragraph => b.type === 'paragraph');
}

describe('T33: customXml range revision round trip', () => {
  test('parser surfaces all eight range markers with id, author and date', async () => {
    const paras = await parsedParagraphs();
    expect(paras).toHaveLength(2);

    expect(paras[0]!.content.map((c) => c.type)).toEqual([
      'customXmlInsRangeStart',
      'run',
      'customXmlInsRangeEnd',
      'run',
    ]);
    expect(paras[0]!.content[0]).toEqual({
      type: 'customXmlInsRangeStart',
      id: 1,
      author: 'Alice',
      date: '2024-01-02T03:04:05Z',
    });
    expect(paras[0]!.content[2]).toEqual({ type: 'customXmlInsRangeEnd', id: 1 });

    const p2 = paras[1]!.content;
    expect(p2.map((c) => c.type)).toEqual([
      'customXmlDelRangeStart',
      'run',
      'customXmlDelRangeEnd',
      'customXmlMoveFromRangeStart',
      'run',
      'customXmlMoveFromRangeEnd',
      'customXmlMoveToRangeStart',
      'run',
      'customXmlMoveToRangeEnd',
    ]);
    // `w:date` is optional in CT_TrackChange — absent here, so absent on the model.
    expect(p2[0]).toEqual({ type: 'customXmlDelRangeStart', id: 2, author: 'Bob' });
    expect(p2[3]).toEqual({
      type: 'customXmlMoveFromRangeStart',
      id: 3,
      author: 'Carol',
      date: '2025-05-06T07:08:09Z',
    });
    expect(p2[8]).toEqual({ type: 'customXmlMoveToRangeEnd', id: 4 });
  });

  test('toProseDoc records the markers as paragraph attrs with text offsets', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const pmDoc = toProseDoc(doc);
    const p1 = pmDoc.maybeChild(0);
    const p2 = pmDoc.maybeChild(1);

    // "Inserted " is 9 characters, so the end marker sits at offset 9.
    expect(p1?.attrs.customXmlRangeMarkers).toEqual([
      {
        kind: 'customXmlInsRangeStart',
        id: 1,
        author: 'Alice',
        date: '2024-01-02T03:04:05Z',
        at: 0,
      },
      { kind: 'customXmlInsRangeEnd', id: 1, at: 9 },
    ]);

    // "Deleted" = 7, "moved away" = 10 → del pair 0–7, moveFrom pair 7–17,
    // moveTo pair 17–27. The text was never edited, so offsets stay exact.
    expect(p2?.attrs.customXmlRangeMarkers).toEqual([
      { kind: 'customXmlDelRangeStart', id: 2, author: 'Bob', at: 0 },
      { kind: 'customXmlDelRangeEnd', id: 2, at: 7 },
      {
        kind: 'customXmlMoveFromRangeStart',
        id: 3,
        author: 'Carol',
        date: '2025-05-06T07:08:09Z',
        at: 7,
      },
      { kind: 'customXmlMoveFromRangeEnd', id: 3, at: 17 },
      { kind: 'customXmlMoveToRangeStart', id: 4, author: 'Carol', at: 17 },
      { kind: 'customXmlMoveToRangeEnd', id: 4, at: 27 },
    ]);
  });

  test('Document → PM → Document keeps every marker in order with its attributes', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const back = fromProseDoc(toProseDoc(doc), doc);
    const paras = back.package.document.content.filter(
      (b): b is Paragraph => b.type === 'paragraph'
    );

    // Regression pin: before this change both paragraphs came back with zero
    // customXml range markers (the parser skipped all eight elements).
    expect(paras[0]!.content.map((c) => c.type)).toEqual([
      'customXmlInsRangeStart',
      'run',
      'customXmlInsRangeEnd',
      'run',
    ]);
    expect(paras[0]!.content[0]).toEqual({
      type: 'customXmlInsRangeStart',
      id: 1,
      author: 'Alice',
      date: '2024-01-02T03:04:05Z',
    });
    expect(paras[0]!.content[2]).toEqual({ type: 'customXmlInsRangeEnd', id: 1 });

    expect(paras[1]!.content.map((c) => c.type)).toEqual([
      'customXmlDelRangeStart',
      'run',
      'customXmlDelRangeEnd',
      'customXmlMoveFromRangeStart',
      'run',
      'customXmlMoveFromRangeEnd',
      'customXmlMoveToRangeStart',
      'run',
      'customXmlMoveToRangeEnd',
    ]);
    expect(paras[1]!.content[0]).toEqual({
      type: 'customXmlDelRangeStart',
      id: 2,
      author: 'Bob',
    });
    expect(paras[1]!.content[5]).toEqual({ type: 'customXmlMoveFromRangeEnd', id: 3 });
  });

  test('serializer re-emits the markers in place around their runs', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));

    expect(xml).toMatch(
      /<w:customXmlInsRangeStart w:id="1" w:author="Alice" w:date="2024-01-02T03:04:05Z"\/><w:r><w:t[^>]*>Inserted <\/w:t><\/w:r><w:customXmlInsRangeEnd w:id="1"\/>/s
    );
    // No `w:date` on the source element → none invented on save.
    expect(xml).toMatch(
      /<w:customXmlDelRangeStart w:id="2" w:author="Bob"\/><w:r><w:t[^>]*>Deleted<\/w:t><\/w:r><w:customXmlDelRangeEnd w:id="2"\/>/s
    );
    expect(xml).toContain(
      '<w:customXmlMoveFromRangeStart w:id="3" w:author="Carol" w:date="2025-05-06T07:08:09Z"/>'
    );
    // The markers sit between runs, not merged to one boundary: the run that
    // falls inside each range is its own `<w:r>`.
    expect(xml).toMatch(
      /<w:customXmlMoveFromRangeStart[^>]*\/><w:r><w:t[^>]*>moved away<\/w:t><\/w:r><w:customXmlMoveFromRangeEnd w:id="3"\/>/s
    );
    expect(xml).toMatch(
      /<w:customXmlMoveToRangeStart[^>]*\/><w:r><w:t[^>]*>moved here<\/w:t><\/w:r><w:customXmlMoveToRangeEnd w:id="4"\/>/s
    );
    expect(xml).toContain('<w:customXmlMoveFromRangeEnd w:id="3"/>');
    expect(xml).toContain('<w:customXmlMoveToRangeStart w:id="4" w:author="Carol"/>');
    expect(xml).toContain('<w:customXmlMoveToRangeEnd w:id="4"/>');
  });

  test('headless repackDocx keeps the range markers (no editor involved)', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const xml = await readDocumentXml(await repackDocx(doc));
    expect(xml).toContain('<w:customXmlInsRangeStart w:id="1" w:author="Alice"');
    expect(xml).toContain('<w:customXmlInsRangeEnd w:id="1"');
    expect(xml).toContain('<w:customXmlDelRangeEnd w:id="2"');
    expect(xml).toContain('<w:customXmlMoveToRangeEnd w:id="4"');
  });

  test('untrusted author/date values are XML-escaped on save', async () => {
    // `w:author`/`w:date` are attacker-controlled in an untrusted DOCX — the
    // serializer must escape them rather than splice them into markup.
    const doc = await parseDocx(await buildFixtureDocx());
    const paras = doc.package.document.content.filter(
      (b): b is Paragraph => b.type === 'paragraph'
    );
    const start = paras[0]!.content.find((c) => c.type === 'customXmlInsRangeStart');
    if (!start || start.type !== 'customXmlInsRangeStart') throw new Error('fixture lost marker');
    start.author = 'x"/><w:evil attr="1';
    start.date = '2024<>&"\'';

    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));
    expect(xml).not.toContain('<w:evil');
    expect(xml).toContain('w:author="x&quot;/&gt;&lt;w:evil attr=&quot;1"');
    expect(xml).toContain('w:date="2024&lt;&gt;&amp;&quot;&apos;"');
  });

  test('a blank author falls back to "Unknown" (CT_TrackChange requires w:author)', async () => {
    const doc = await parseDocx(
      await buildFixtureDocx(DOC_XML.replace('w:author="Bob"', 'w:author="   "'))
    );
    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));
    expect(xml).toContain('<w:customXmlDelRangeStart w:id="2" w:author="Unknown"/>');
  });

  test('a non-numeric w:id clamps to 0 instead of writing NaN', async () => {
    const doc = await parseDocx(
      await buildFixtureDocx(DOC_XML.replace('w:id="1" w:author', 'w:id="abc" w:author'))
    );
    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));
    expect(xml).not.toContain('NaN');
    expect(xml).toContain('<w:customXmlInsRangeStart w:id="0" w:author="Alice"');
  });
});
