import { describe, expect, test } from 'bun:test';
import JSZip from 'jszip';
import { parseDocx } from '../parser';
import { repackDocx } from '../rezip';
import { toProseDoc } from '../../prosemirror/conversion/toProseDoc';
import { fromProseDoc } from '../../prosemirror/conversion/fromProseDoc';
import { serializeDocument } from '../serializer/documentSerializer';
import type { Paragraph } from '../../types/document';

// T32 (issue #184): tracked list-assignment revisions
// (`<w:pPr><w:numPr><w:ins w:id w:author w:date/>`) round trip.
//
// Schema facts (verified against reference/ecma-376/part1/schemas/wml.xsd):
// - `CT_NumPr` (wml.xsd:1004) is `sequence(ilvl?, numId?, ins?)` — `ins` is
//   `CT_TrackChange`, i.e. the `(w:id, w:author, w:date)` triple, and is the
//   LAST child.
// - `CT_NumPr` has NO `del` member — "numbering was removed" is expressed by
//   a `w:pPrChange` whose prior `<w:pPr>` still carries the numbering.
// - `<w:numberingChange>` does not exist in `wml.xsd` (zero matches across
//   `reference/ecma-376/`), so it is not modeled — see the PR body.
//
// Real zipped DOCX fixture, no string-only model tests.

const DOC_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr>
        <w:numPr>
          <w:ilvl w:val="0"/>
          <w:numId w:val="1"/>
          <w:ins w:id="201" w:author="Alice" w:date="2024-01-02T03:04:05Z"/>
        </w:numPr>
      </w:pPr>
      <w:r><w:t>Bullet added under track changes</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr>
        <w:numPr>
          <w:ilvl w:val="1"/>
          <w:numId w:val="2"/>
          <w:ins w:id="202" w:author="A &amp; B &lt;C&gt;"/>
        </w:numPr>
        <w:pPrChange w:id="203" w:author="Bob" w:date="2024-02-03T04:05:06Z">
          <w:pPr>
            <w:numPr>
              <w:ilvl w:val="0"/>
              <w:numId w:val="5"/>
            </w:numPr>
          </w:pPr>
        </w:pPrChange>
      </w:pPr>
      <w:r><w:t>Renumbered from list 5</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr>
        <w:numPr>
          <w:numId w:val="7"/>
        </w:numPr>
      </w:pPr>
      <w:r><w:t>Plain list item, no revision</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr>
        <w:numPr>
          <w:ins w:id="204" w:author="Cara"/>
        </w:numPr>
      </w:pPr>
      <w:r><w:t>Marker without numId/ilvl</w:t></w:r>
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

function parasOf(doc: Awaited<ReturnType<typeof parseDocx>>): Paragraph[] {
  return doc.package.document.content.filter((b): b is Paragraph => b.type === 'paragraph');
}

describe('T32: numbering-change (`w:numPr/w:ins`) round trip', () => {
  test('parser surfaces numPrIns alongside the numbering it applies to', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const paras = parasOf(doc);
    expect(paras).toHaveLength(4);

    // The numbering itself still parses — a tracked-inserted numPr reads as the
    // accepted list state (Word renders the marker).
    expect(paras[0]!.formatting?.numPr).toEqual({ ilvl: 0, numId: 1 });
    expect(paras[0]!.numPrIns).toMatchObject({ id: 201, author: 'Alice' });
    expect(paras[0]!.numPrIns?.date).toBe('2024-01-02T03:04:05Z');

    // Dated-less marker + prior numbering carried by the sibling pPrChange.
    expect(paras[1]!.numPrIns).toMatchObject({ id: 202, author: 'A & B <C>' });
    expect(paras[1]!.numPrIns?.date).toBeUndefined();
    expect(paras[1]!.propertyChanges?.[0]?.previousFormatting?.numPr).toEqual({
      ilvl: 0,
      numId: 5,
    });

    // Control paragraph: numbering without a revision marker stays untouched.
    expect(paras[2]!.formatting?.numPr).toEqual({ numId: 7 });
    expect(paras[2]!.numPrIns).toBeUndefined();

    // Degenerate `<w:numPr><w:ins/></w:numPr>`: marker kept, no numbering.
    expect(paras[3]!.formatting?.numPr).toBeUndefined();
    expect(paras[3]!.numPrIns).toMatchObject({ id: 204, author: 'Cara' });
  });

  test('toProseDoc → fromProseDoc preserves the marker', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const pmDoc = toProseDoc(doc);

    expect(pmDoc.maybeChild(0)?.attrs.numPrIns).toMatchObject({
      revisionId: 201,
      author: 'Alice',
      date: '2024-01-02T03:04:05Z',
    });
    expect(pmDoc.maybeChild(2)?.attrs.numPrIns).toBeNull();
    expect(pmDoc.maybeChild(0)?.attrs.numPr).toEqual({ ilvl: 0, numId: 1 });

    const backToModel = fromProseDoc(pmDoc, doc);
    const paras = parasOf(backToModel);
    expect(paras[0]!.numPrIns).toMatchObject({ id: 201, author: 'Alice' });
    expect(paras[1]!.numPrIns).toMatchObject({ id: 202, author: 'A & B <C>' });
    expect(paras[2]!.numPrIns).toBeUndefined();
    expect(paras[3]!.numPrIns).toMatchObject({ id: 204, author: 'Cara' });
    // The numbering survives next to the marker.
    expect(paras[0]!.formatting?.numPr).toEqual({ ilvl: 0, numId: 1 });
  });

  test('serializer emits the marker last inside w:numPr, escaped', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const xml = serializeDocument(fromProseDoc(toProseDoc(doc), doc));

    // CT_NumPr ordering: ilvl, numId, ins (wml.xsd:1004).
    expect(xml).toContain(
      '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/>' +
        '<w:ins w:id="201" w:author="Alice" w:date="2024-01-02T03:04:05Z"/></w:numPr>'
    );
    // Attacker-derived author is escaped on write; dateless marker omits w:date.
    expect(xml).toContain('<w:ins w:id="202" w:author="A &amp; B &lt;C&gt;"/></w:numPr>');
    // Control paragraph keeps its plain numbering, marker-free.
    expect(xml).toContain('<w:numPr><w:numId w:val="7"/></w:numPr>');
    // Degenerate marker-only numPr survives verbatim.
    expect(xml).toContain('<w:numPr><w:ins w:id="204" w:author="Cara"/></w:numPr>');
  });

  test('headless repackDocx keeps the markers (no editor involved)', async () => {
    const doc = await parseDocx(await buildFixtureDocx());
    const xml = await readDocumentXml(await repackDocx(doc));
    for (const id of [201, 202, 204]) {
      expect(xml).toContain(`<w:ins w:id="${id}"`);
    }
    expect(xml).toContain('w:pPrChange w:id="203"');
  });
});
