/**
 * Issue #170 — absolutely positioned VML images were treated as inline.
 *
 * A `<v:shape style="position:absolute;...">` picture now maps its VML style
 * onto an anchored `Image` (anchor + offsets + wrap) instead of falling through
 * to the inline path. In-flow VML pictures are unchanged.
 *
 * Background: https://github.com/xcrong/docx-editor/issues/170
 */

import { describe, expect, test } from 'bun:test';
import JSZip from 'jszip';
import { parseXml, findAllDeep, type XmlElement } from './xmlParser';
import { parseVmlImageContent } from './vmlImageParser';
import { parseDrawing } from './imageParser';
import { serializeRun } from './serializer/runSerializer';
import { parseDocx } from './parser';
import { repackDocx } from './rezip';
import type { RelationshipMap, MediaFile, Image, Run } from '../types/document';

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" ' +
  'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const EMU_PER_PX = 914400 / 96; // 9525

function pictWithStyle(style: string): string {
  return `<w:r ${NS}><w:pict>
    <v:shape id="Picture 1" type="#_x0000_t75" style="${style}">
      <v:imagedata r:id="rId7" o:title="logo"/>
    </v:shape>
  </w:pict></w:r>`;
}

function pictEl(xml: string): XmlElement {
  const root = parseXml(xml)!;
  return findAllDeep(root, 'w', 'pict')[0];
}

const rels: RelationshipMap = new Map([
  ['rId7', { id: 'rId7', type: 'image', target: 'media/logo.png', targetMode: 'Internal' }],
] as unknown as [string, never][]);
const media: Map<string, MediaFile> = new Map([
  [
    'media/logo.png',
    { path: 'word/media/logo.png', dataUrl: 'data:image/png;base64,AAA', mimeType: 'image/png' },
  ],
] as unknown as [string, never][]);

function parse(style: string): Image {
  const result = parseVmlImageContent(pictEl(pictWithStyle(style)), rels, media);
  expect(result).not.toBeNull();
  return result!.image;
}

describe('issue #170 — VML absolute positioning', () => {
  test('position:absolute + margin-left/margin-top becomes an anchored image', () => {
    const image = parse(
      'position:absolute;margin-left:72pt;margin-top:36pt;width:120pt;height:40pt;z-index:1'
    );
    // Out of the inline flow: wrapNone variant, not 'inline'.
    expect(image.wrap.type).toBe('inFront');
    // No mso-position-*-relative → the offsets are page coordinates.
    // 72pt = 1in = 96px = 914400 EMU; 36pt = 48px = 457200 EMU.
    expect(image.position).toEqual({
      horizontal: { relativeTo: 'page', posOffset: 914400 },
      vertical: { relativeTo: 'page', posOffset: 457200 },
    });
  });

  test('left/top are used when margin-* is absent', () => {
    const image = parse('position:absolute;left:100px;top:50px;width:100px;height:50px');
    expect(image.wrap.type).toBe('inFront');
    expect(image.position).toEqual({
      horizontal: { relativeTo: 'page', posOffset: 100 * EMU_PER_PX },
      vertical: { relativeTo: 'page', posOffset: 50 * EMU_PER_PX },
    });
  });

  test('position:absolute with case/whitespace variants is still detected', () => {
    const image = parse(' position : Absolute ; width:100px;height:50px;left:10px;top:10px');
    expect(image.wrap.type).toBe('inFront');
    expect(image.position?.horizontal.posOffset).toBe(10 * EMU_PER_PX);
  });

  test('negative z-index maps to wrap behind', () => {
    const image = parse(
      'position:absolute;margin-left:0;margin-top:0;width:100px;height:50px;z-index:-251658240'
    );
    expect(image.wrap.type).toBe('behind');
  });

  test('zero/positive z-index is in front', () => {
    expect(parse('position:absolute;width:100px;height:50px;z-index:0').wrap.type).toBe('inFront');
    expect(parse('position:absolute;width:100px;height:50px;z-index:251659264').wrap.type).toBe(
      'inFront'
    );
  });

  test('mso-position-* relative variants drive the anchor', () => {
    const image = parse(
      'position:absolute;margin-left:100px;margin-top:50px;width:100px;height:50px;' +
        'mso-position-horizontal-relative:margin;mso-position-vertical-relative:text'
    );
    expect(image.position).toEqual({
      horizontal: { relativeTo: 'margin', posOffset: 100 * EMU_PER_PX },
      vertical: { relativeTo: 'paragraph', posOffset: 50 * EMU_PER_PX },
    });
  });

  test('mso-position-*-relative margin spellings map onto OOXML margin anchors', () => {
    const leftMargin = parse(
      'position:absolute;left:10px;top:10px;width:100px;height:50px;' +
        'mso-position-horizontal-relative:left-margin;mso-position-vertical-relative:top-margin'
    );
    expect(leftMargin.position?.horizontal.relativeTo).toBe('leftMargin');
    expect(leftMargin.position?.vertical.relativeTo).toBe('topMargin');

    const charLine = parse(
      'position:absolute;left:10px;top:10px;width:100px;height:50px;' +
        'mso-position-horizontal-relative:char;mso-position-vertical-relative:line'
    );
    expect(charLine.position?.horizontal.relativeTo).toBe('character');
    expect(charLine.position?.vertical.relativeTo).toBe('line');
  });

  test('mso-position-horizontal/vertical alignment beats the stale offset', () => {
    // Word's watermark-shaped style: margin-left:0 with a centered alignment.
    const image = parse(
      'position:absolute;margin-left:0;margin-top:0;width:100px;height:50px;' +
        'mso-position-horizontal:center;mso-position-horizontal-relative:margin;' +
        'mso-position-vertical:center;mso-position-vertical-relative:margin'
    );
    expect(image.wrap.type).toBe('inFront');
    expect(image.position).toEqual({
      horizontal: { relativeTo: 'margin', alignment: 'center' },
      vertical: { relativeTo: 'margin', alignment: 'center' },
    });
  });

  test('non-absolute VML shapes keep the inline behaviour', () => {
    const plain = parse('width:120pt;height:40pt');
    expect(plain.wrap).toEqual({ type: 'inline' });
    expect(plain.position).toBeUndefined();

    const relative = parse('position:relative;width:120pt;height:40pt;left:20pt');
    expect(relative.wrap).toEqual({ type: 'inline' });
    expect(relative.position).toBeUndefined();
  });

  test('size/media fields are unaffected by the anchoring', () => {
    const image = parse('position:absolute;left:10px;top:10px;width:120pt;height:40pt');
    expect(image.rId).toBe('rId7');
    expect(image.src).toBe('data:image/png;base64,AAA');
    expect(Math.round(image.size.width / image.size.height)).toBe(3);
  });
});

describe('issue #170 — anchored VML image round-trip', () => {
  /** Parse the `<w:drawing>` payload back out of a serialized `<w:r>`. */
  function reparseRunImage(xml: string): Image | null {
    const drawingNs =
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
      'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const doc = parseXml(`<root ${drawingNs}>${xml}</root>`);
    const root = (doc!.elements as XmlElement[])[0];
    const wr = (root.elements as XmlElement[])[0];
    const drawing = (wr.elements as XmlElement[])[0];
    return parseDrawing(drawing, undefined, undefined);
  }

  test('serializes to wp:anchor and reparses with the same wrap + offsets', () => {
    const image = parse(
      'position:absolute;margin-left:72pt;margin-top:36pt;width:120pt;height:40pt;z-index:1'
    );
    const run: Run = { type: 'run', content: [{ type: 'drawing', image }] };
    const xml = serializeRun(run);

    expect(xml).toContain('<wp:anchor');
    expect(xml).toContain('<wp:wrapNone/>');
    expect(xml).toContain('<wp:positionH relativeFrom="page">');
    expect(xml).toContain('<wp:posOffset>914400</wp:posOffset>');
    expect(xml).toContain('<wp:posOffset>457200</wp:posOffset>');
    // The relationship reference survives — the media part isn't re-embedded.
    expect(xml).toContain('r:embed="rId7"');

    const reparsed = reparseRunImage(xml);
    expect(reparsed?.wrap.type).toBe('inFront');
    expect(reparsed?.position).toEqual(image.position);
    expect(reparsed?.rId).toBe('rId7');
  });

  test('negative z-index round-trips as behindDoc + wrap behind', () => {
    const image = parse(
      'position:absolute;margin-left:0;margin-top:0;width:120pt;height:40pt;z-index:-1'
    );
    const xml = serializeRun({ type: 'run', content: [{ type: 'drawing', image }] });
    expect(xml).toContain('behindDoc="1"');
    expect(reparseRunImage(xml)?.wrap.type).toBe('behind');
  });

  test('an absolute VML header picture survives a full parse → repack', async () => {
    const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const NS_V = 'urn:schemas-microsoft-com:vml';
    const NS_O = 'urn:schemas-microsoft-com:office:office';
    const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
    const NS_PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const PNG_BASE64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${NS_CT}">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Default Extension="png" ContentType="image/png"/>` +
        `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
        `<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>` +
        `</Types>`
    );
    zip.file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS_PR}">` +
        `<Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="word/document.xml"/>` +
        `</Relationships>`
    );
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}"><w:body>` +
        `<w:p><w:r><w:t>Body</w:t></w:r></w:p>` +
        `<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/>` +
        `<w:pgSz w:w="12240" w:h="15840"/>` +
        `<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/>` +
        `</w:sectPr></w:body></w:document>`
    );
    zip.file(
      'word/_rels/document.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS_PR}">` +
        `<Relationship Id="rIdHdr" Type="${NS_R}/header" Target="header1.xml"/>` +
        `</Relationships>`
    );
    zip.file(
      'word/header1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<w:hdr xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:v="${NS_V}" xmlns:o="${NS_O}">` +
        `<w:p><w:r><w:pict>` +
        `<v:shape id="Picture 1" type="#_x0000_t75" ` +
        `style="position:absolute;margin-left:72pt;margin-top:36pt;width:120pt;height:40pt;z-index:1">` +
        `<v:imagedata r:id="rIdImg" o:title="logo"/>` +
        `</v:shape></w:pict></w:r></w:p></w:hdr>`
    );
    zip.file(
      'word/_rels/header1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS_PR}">` +
        `<Relationship Id="rIdImg" Type="${NS_R}/image" Target="media/logo.png"/>` +
        `</Relationships>`
    );
    zip.file('word/media/logo.png', PNG_BASE64, { base64: true });

    const docx = new Uint8Array(await zip.generateAsync({ type: 'arraybuffer' }));
    const doc = await parseDocx(docx, { preloadFonts: false });

    // The header image is anchored, not inline.
    const header = [...doc.package.headers!.values()][0];
    const images: Image[] = [];
    for (const block of header.content) {
      const para = block as { type: string; content?: unknown[] };
      if (para.type !== 'paragraph') continue;
      for (const item of para.content ?? []) {
        const it = item as { type: string; content?: unknown[] };
        const runs = it.type === 'run' ? (it.content ?? []) : [item];
        for (const r of runs) {
          const rn = r as { type: string; image?: Image };
          if (rn.type === 'drawing' && rn.image) images.push(rn.image);
        }
      }
    }
    expect(images.length).toBe(1);
    expect(images[0].wrap.type).toBe('inFront');
    expect(images[0].position).toEqual({
      horizontal: { relativeTo: 'page', posOffset: 914400 },
      vertical: { relativeTo: 'page', posOffset: 457200 },
    });

    // Saving back: an unedited header re-emits its original bytes, so the VML
    // source (and the media part) survive the round-trip untouched.
    const repacked = await repackDocx(doc);
    const outZip = await JSZip.loadAsync(repacked);
    const headerXml = await outZip.file('word/header1.xml')!.async('string');
    expect(headerXml).toContain('<v:shape id="Picture 1"');
    expect(headerXml).toContain('position:absolute');
    expect(headerXml).toContain('<v:imagedata r:id="rIdImg"');
    expect(outZip.file('word/media/logo.png')).not.toBeNull();
    expect(await outZip.file('word/media/logo.png')!.async('base64')).toBe(PNG_BASE64);

    // Once the header is edited (verbatim bytes dropped) the model is what
    // gets written — the anchored image serializes as wp:anchor, keeping the
    // relationship reference and the offsets.
    header.verbatimXml = undefined;
    const repackedEdited = await repackDocx(doc);
    const editedZip = await JSZip.loadAsync(repackedEdited);
    const editedXml = await editedZip.file('word/header1.xml')!.async('string');
    expect(editedXml).toContain('<wp:anchor');
    expect(editedXml).toContain('<wp:wrapNone/>');
    expect(editedXml).toContain('<wp:posOffset>914400</wp:posOffset>');
    expect(editedXml).toContain('r:embed="rIdImg"');
    expect(editedZip.file('word/media/logo.png')).not.toBeNull();
  });
});
