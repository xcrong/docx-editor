/**
 * Issue #176 — VML watermark variants the #777 rule still missed.
 *
 * Two real Word/VML spellings were mis-read, both silently (the watermark was
 * claimed, but with the wrong opacity/washout, so it painted as a hard opaque
 * block and a re-save dropped the attribute):
 *
 * 1. `v:fill/@opacity` is a VML fraction (VgFraction) — `.5`, `50%`, or a
 *    1/65536-th fixed point with a trailing `f` (`32768f` = 0.5), per ECMA-376
 *    Part 4 §v:fill and the VML "Opacity Attribute (Fill)" doc (`<v:fill
 *    opacity="50%" color="red"/>` is its own example). `parseFloat` on the
 *    percent / fixed-point form yields 50 / 32768, so `semitransparent` came
 *    out false.
 * 2. `v:imagedata` gain/blacklevel — the washout fingerprint — was read under
 *    inconsistent names: `isWatermarkShape` accepted `o:gain` but the extracted
 *    `washout` flag only looked at the unprefixed attributes, and `o:blacklevel`
 *    was not recognized at all, so such a shape fell through to the inline
 *    picture path.
 *
 * The #777 invariant still holds: an ordinary VML header picture is never
 * claimed as a watermark.
 */

import { describe, expect, test } from 'bun:test';
import { parseXml, type XmlElement } from './xmlParser';
import { parseHeader } from './headerFooterParser';
import { extractWatermark } from './vmlWatermarkParser';
import { serializeWatermark } from './serializer/vmlWatermarkSerializer';
import type {
  MediaFile,
  PictureWatermark,
  RelationshipMap,
  TextWatermark,
} from '../types/document';

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:v="urn:schemas-microsoft-com:vml" ' +
  'xmlns:o="urn:schemas-microsoft-com:office:office" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function hdr(inner: string): XmlElement {
  return parseXml(`<w:hdr ${NS}>${inner}</w:hdr>`)!;
}

/** A Word text watermark whose only variable is the `v:fill` opacity spelling. */
function textWatermarkHeader(opacity: string): XmlElement {
  return hdr(
    `<w:p><w:r><w:pict>
      <v:shape id="PowerPlusWaterMarkObject1" type="#_x0000_t136"
        style="position:absolute;width:415.2pt;height:207.6pt;rotation:315"
        fillcolor="silver" stroked="f">
        <v:fill opacity="${opacity}"/>
        <v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="DRAFT"/>
      </v:shape>
    </w:pict></w:r></w:p>`
  );
}

/** A picture watermark shape whose id carries no "watermark" marker. */
function pictureWatermarkHeader(imageAttrs: string): XmlElement {
  return hdr(
    `<w:p><w:r><w:pict>
      <v:shape id="shape1" type="#_x0000_t75" style="width:200pt;height:100pt">
        <v:imagedata r:id="rId1" o:title="watermark" ${imageAttrs}/>
      </v:shape>
    </w:pict></w:r></w:p>`
  );
}

const rels: RelationshipMap = new Map([
  ['rId1', { id: 'rId1', type: 'image', target: 'media/wm.png', targetMode: 'Internal' }],
] as unknown as [string, never][]);
const media: Map<string, MediaFile> = new Map([
  [
    'media/wm.png',
    { path: 'word/media/wm.png', dataUrl: 'data:image/png;base64,AAA', mimeType: 'image/png' },
  ],
] as unknown as [string, never][]);

describe('issue #176 — VML fraction opacity on v:fill', () => {
  test('percentage opacity ("50%") reads as semitransparent', () => {
    const wm = extractWatermark(textWatermarkHeader('50%')) as TextWatermark;
    expect(wm.kind).toBe('text');
    expect(wm.text).toBe('DRAFT');
    expect(wm.semitransparent).toBe(true);
  });

  test('fixed-point opacity ("32768f" = 0.5) reads as semitransparent', () => {
    const wm = extractWatermark(textWatermarkHeader('32768f')) as TextWatermark;
    expect(wm.semitransparent).toBe(true);
  });

  test('decimal opacity (".5") still reads as semitransparent', () => {
    const wm = extractWatermark(textWatermarkHeader('.5')) as TextWatermark;
    expect(wm.semitransparent).toBe(true);
  });

  test('opaque spellings stay opaque ("1", "100%", "65536f")', () => {
    for (const opacity of ['1', '100%', '65536f']) {
      const wm = extractWatermark(textWatermarkHeader(opacity)) as TextWatermark;
      expect(wm.kind).toBe('text');
      expect(wm.semitransparent).toBe(false);
    }
  });

  test('unparseable opacity does not claim semitransparency', () => {
    const wm = extractWatermark(textWatermarkHeader('nonsense')) as TextWatermark;
    expect(wm.semitransparent).toBe(false);
  });

  test('a percent-opacity watermark re-serializes with its transparency intact', () => {
    const wm = extractWatermark(textWatermarkHeader('50%'))!;
    expect(serializeWatermark(wm)).toContain('v:fill opacity=".5"');
  });
});

describe('issue #176 — imagedata washout attributes under either prefix', () => {
  test('o:gain / o:blacklevel are claimed AND keep washout', () => {
    const wm = extractWatermark(
      pictureWatermarkHeader('o:gain="19661f" o:blacklevel="22938f"')
    ) as PictureWatermark;
    expect(wm?.kind).toBe('picture');
    expect(wm.washout).toBe(true);
    expect(wm.relId).toBe('rId1');
  });

  test('o:blacklevel alone is still recognized as a watermark', () => {
    const wm = extractWatermark(
      pictureWatermarkHeader('o:blacklevel="22938f"')
    ) as PictureWatermark;
    expect(wm?.kind).toBe('picture');
    expect(wm.washout).toBe(true);
  });

  test('a washed-out watermark re-serializes with gain/blacklevel', () => {
    const wm = extractWatermark(pictureWatermarkHeader('o:gain="19661f"'))!;
    const xml = serializeWatermark(wm);
    expect(xml).toContain('gain="19661f"');
    expect(xml).toContain('blacklevel="22938f"');
  });
});

describe('issue #176 — #777 invariant holds', () => {
  const LOGO = hdr(
    `<w:p><w:r><w:pict>
      <v:shape id="Picture 1" type="#_x0000_t75" style="width:120pt;height:40pt">
        <v:imagedata r:id="rId1" o:title="logo"/>
      </v:shape>
    </w:pict></w:r></w:p>`
  );

  test('an ordinary VML header picture is still not claimed', () => {
    expect(extractWatermark(LOGO, rels, media)).toBeUndefined();
  });

  test('a percent-opacity text watermark header keeps its pict run out of content', () => {
    const headerXml = `<w:hdr ${NS}>
      <w:p><w:r><w:pict>
        <v:shape id="PowerPlusWaterMarkObject1" type="#_x0000_t136"
          style="position:absolute;width:415.2pt;height:207.6pt;rotation:315"
          fillcolor="silver" stroked="f">
          <v:fill opacity="50%"/>
          <v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="DRAFT"/>
        </v:shape>
      </w:pict></w:r></w:p>
      <w:p><w:r><w:t>Header text</w:t></w:r></w:p>
    </w:hdr>`;

    const header = parseHeader(headerXml, 'default', null, null, null, rels, media);
    expect(header.watermark?.kind).toBe('text');
    expect((header.watermark as TextWatermark).semitransparent).toBe(true);

    // The owning w:pict run stays ignored by the run parser — no drawings leak
    // into the editable header content.
    const leaks = JSON.stringify(header.content).includes('"drawing"');
    expect(leaks).toBe(false);
  });
});
