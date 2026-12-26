/**
 * Inline ↔ anchor image structure conversion (#172).
 *
 * `setImageWrapType` is the single path between the two OOXML drawing
 * structures: an inline image serializes as `<wp:inline>` (glyph in the line),
 * an anchored one as `<wp:anchor>` (positioned float). Switching in either
 * direction must not drop the image's content attributes (src, rId, alt,
 * size, crop, outline, opacity, hyperlink, transform) and must emit the
 * matching structure on save.
 */

import { describe, expect, test } from 'bun:test';
import { EditorState, type Transaction } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import { schema } from '../schema';
import { setImageWrapType } from './image';
import { fromProseDoc } from '../conversion/fromProseDoc';
import { serializeRun } from '../../docx/serializer/runSerializer';
import type { Image, Paragraph, Run } from '../../types/document';

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** Content attributes that must survive either conversion. */
const CONTENT_ATTRS = {
  src: PNG,
  alt: 'Chart of quarterly revenue',
  title: 'revenue.png',
  width: 320,
  height: 180,
  rId: 'rId42',
  transform: 'rotate(90deg) scaleX(-1)',
  borderWidth: 2,
  borderColor: '#336699',
  borderStyle: 'dashed',
  hlinkHref: 'https://example.com/report',
  hlinkRId: 'rId7',
  cropTop: 0.1,
  cropRight: 0.2,
  cropBottom: 0.05,
  cropLeft: 0.15,
  opacity: 0.5,
} as const;

function buildDoc(imageAttrs: Record<string, unknown>): PMNode {
  const image = schema.nodes.image.create(imageAttrs);
  const paragraph = schema.nodes.paragraph.create({}, [schema.text('see '), image]);
  return schema.nodes.doc.create({}, [paragraph]);
}

function imagePos(doc: PMNode): number {
  let pos = -1;
  doc.descendants((node, p) => {
    if (node.type.name === 'image') {
      pos = p;
      return false;
    }
    return true;
  });
  if (pos < 0) throw new Error('expected the document to contain an image node');
  return pos;
}

/** Run the command against an EditorState and return the resulting doc. */
function runCommand(
  doc: PMNode,
  pos: number,
  target: Parameters<typeof setImageWrapType>[1],
  opts?: Parameters<typeof setImageWrapType>[2]
): PMNode {
  let state = EditorState.create({ doc });
  const dispatch = (tr: Transaction) => {
    state = state.apply(tr);
  };
  const handled = setImageWrapType(pos, target, opts)(state, dispatch);
  expect(handled, 'setImageWrapType must report the transition as handled').toBe(true);
  return state.doc;
}

/** The single Image model a serialized PM doc produces. */
function imageModel(doc: PMNode): Image {
  const out = fromProseDoc(doc);
  const para = out.package.document.content[0] as Paragraph;
  for (const run of para.content as Run[]) {
    const drawing = run.content?.find((c) => c.type === 'drawing');
    if (drawing && drawing.type === 'drawing') return drawing.image;
  }
  throw new Error('expected the serialized paragraph to contain a drawing');
}

/** Serialize that Image model to run XML to assert the emitted structure. */
function imageXml(doc: PMNode): string {
  return serializeRun({ type: 'run', content: [{ type: 'drawing', image: imageModel(doc) }] });
}

describe('inline → anchor conversion', () => {
  const inlineDoc = buildDoc({ ...CONTENT_ATTRS, wrapType: 'inline', displayMode: 'inline' });

  test('promotes an inline image to a wp:anchor float at the caller-measured offset', () => {
    const next = runCommand(inlineDoc, imagePos(inlineDoc), 'square', {
      initialPositionEmu: { horizontalEmu: 914400, verticalEmu: 457200 },
    });
    const node = next.nodeAt(imagePos(next));
    expect(node?.attrs.wrapType).toBe('square');
    expect(node?.attrs.displayMode).toBe('float');
    expect(node?.attrs.cssFloat).toBe('left');
    expect(node?.attrs.wrapText).toBe('right');
    expect(node?.attrs.position).toEqual({
      horizontal: { relativeTo: 'column', posOffset: 914400 },
      vertical: { relativeTo: 'paragraph', posOffset: 457200 },
    });
  });

  test('keeps every content attribute across the promotion', () => {
    const next = runCommand(inlineDoc, imagePos(inlineDoc), 'squareLeft', {
      initialPositionEmu: { horizontalEmu: 100, verticalEmu: 200 },
    });
    const attrs = next.nodeAt(imagePos(next))?.attrs;
    for (const [key, value] of Object.entries(CONTENT_ATTRS)) {
      expect(attrs?.[key], `${key} must survive inline → anchor`).toEqual(value);
    }
  });

  test('serializes as <wp:anchor> with the seeded position, not <wp:inline>', () => {
    const next = runCommand(inlineDoc, imagePos(inlineDoc), 'squareRight', {
      initialPositionEmu: { horizontalEmu: 914400, verticalEmu: 457200 },
    });
    const xml = imageXml(next);
    expect(xml).toContain('<wp:anchor');
    expect(xml).not.toContain('<wp:inline');
    expect(xml).toContain(
      '<wp:positionH relativeFrom="column"><wp:posOffset>914400</wp:posOffset>'
    );
    expect(xml).toContain(
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>457200</wp:posOffset>'
    );
    expect(xml).toContain('<wp:wrapSquare');
    expect(xml).toContain('wrapText="left"');
    // Content attrs ride along into the DrawingML payload.
    expect(xml).toContain('descr="Chart of quarterly revenue"');
    expect(xml).toContain('r:embed="rId42"');
    expect(xml).toContain('r:id="rId7"');
    expect(xml).toContain('<a:srcRect');
    expect(xml).toContain('<a:alphaModFix amt="50000"/>');
    expect(xml).toContain('<a:ext cx="3048000" cy="1714500"/>');
  });

  test('falls back to a 0,0 anchor when no initialPositionEmu is supplied', () => {
    const next = runCommand(inlineDoc, imagePos(inlineDoc), 'behind');
    expect(next.nodeAt(imagePos(next))?.attrs.position).toEqual({
      horizontal: { relativeTo: 'column', posOffset: 0 },
      vertical: { relativeTo: 'paragraph', posOffset: 0 },
    });
  });

  test('reaches a topAndBottom block image', () => {
    const next = runCommand(inlineDoc, imagePos(inlineDoc), 'topAndBottom');
    const attrs = next.nodeAt(imagePos(next))?.attrs;
    expect(attrs?.wrapType).toBe('topAndBottom');
    expect(attrs?.displayMode).toBe('block');
    expect(imageXml(next)).toContain('<wp:wrapTopAndBottom/>');
  });
});

describe('anchor → inline conversion', () => {
  const anchorDoc = buildDoc({
    ...CONTENT_ATTRS,
    wrapType: 'tight',
    displayMode: 'float',
    cssFloat: 'right',
    wrapText: 'left',
    distTop: 3,
    distBottom: 4,
    distLeft: 9,
    distRight: 18,
    position: {
      horizontal: { relativeTo: 'column', posOffset: 914400 },
      vertical: { relativeTo: 'paragraph', posOffset: 457200 },
    },
    wrapPolygon: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 1 },
    ],
    layoutInCell: false,
    allowOverlap: false,
    effectExtentTop: 1,
    effectExtentBottom: 2,
    effectExtentLeft: 3,
    effectExtentRight: 4,
  });

  test('demotes an anchored image to an inline glyph and clears every anchor-only attr', () => {
    const next = runCommand(anchorDoc, imagePos(anchorDoc), 'inline');
    const attrs = next.nodeAt(imagePos(next))?.attrs;
    expect(attrs?.wrapType).toBe('inline');
    expect(attrs?.displayMode).toBe('inline');
    expect(attrs?.cssFloat).toBe('none');
    // Cleared attrs read back as PM's schema default (`null`).
    expect(attrs?.wrapText).toBeNull();
    expect(attrs?.position).toBeNull();
    expect(attrs?.distTop).toBeNull();
    expect(attrs?.distBottom).toBeNull();
    expect(attrs?.distLeft).toBeNull();
    expect(attrs?.distRight).toBeNull();
  });

  test('keeps every content attribute across the demotion', () => {
    const next = runCommand(anchorDoc, imagePos(anchorDoc), 'inline');
    const attrs = next.nodeAt(imagePos(next))?.attrs;
    for (const [key, value] of Object.entries(CONTENT_ATTRS)) {
      expect(attrs?.[key], `${key} must survive anchor → inline`).toEqual(value);
    }
  });

  test('serializes as <wp:inline> with zero wrap distances, not <wp:anchor>', () => {
    const next = runCommand(anchorDoc, imagePos(anchorDoc), 'inline');
    const xml = imageXml(next);
    expect(xml).toContain('<wp:inline');
    expect(xml).not.toContain('<wp:anchor');
    expect(xml).toContain('distT="0" distB="0" distL="0" distR="0"');
    expect(xml).not.toContain('<wp:positionH');
    expect(xml).not.toContain('<wp:wrap');
    expect(xml).not.toContain('<wp:wrapPolygon');
    expect(xml).toContain('descr="Chart of quarterly revenue"');
    expect(xml).toContain('r:embed="rId42"');
  });

  test('round-trip: inline → anchor → inline restores an inline image', () => {
    const inlineDoc = buildDoc({ ...CONTENT_ATTRS, wrapType: 'inline', displayMode: 'inline' });
    const promoted = runCommand(inlineDoc, imagePos(inlineDoc), 'squareLeft', {
      initialPositionEmu: { horizontalEmu: 914400, verticalEmu: 457200 },
    });
    const demoted = runCommand(promoted, imagePos(promoted), 'inline');
    const attrs = demoted.nodeAt(imagePos(demoted))?.attrs;
    expect(attrs?.wrapType).toBe('inline');
    expect(attrs?.position).toBeNull();
    for (const [key, value] of Object.entries(CONTENT_ATTRS)) {
      expect(attrs?.[key], `${key} must survive the full round-trip`).toEqual(value);
    }
    expect(imageXml(demoted)).toContain('<wp:inline');
  });
});

describe('anchor → anchor keeps the existing position', () => {
  test('flipping square left/right reuses the stored anchor position', () => {
    const anchorDoc = buildDoc({
      src: PNG,
      width: 100,
      height: 100,
      rId: 'rId1',
      wrapType: 'square',
      displayMode: 'float',
      cssFloat: 'left',
      wrapText: 'right',
      position: {
        horizontal: { relativeTo: 'column', posOffset: 111 },
        vertical: { relativeTo: 'paragraph', posOffset: 222 },
      },
    });
    const next = runCommand(anchorDoc, imagePos(anchorDoc), 'squareRight', {
      // A caller-measured offset must not displace an already-anchored float.
      initialPositionEmu: { horizontalEmu: 999, verticalEmu: 888 },
    });
    const attrs = next.nodeAt(imagePos(next))?.attrs;
    expect(attrs?.cssFloat).toBe('right');
    expect(attrs?.wrapText).toBe('left');
    expect(attrs?.position).toEqual({
      horizontal: { relativeTo: 'column', posOffset: 111 },
      vertical: { relativeTo: 'paragraph', posOffset: 222 },
    });
  });

  test('squareLeft keeps a tight wrap type so the wrap polygon survives', () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0.5, y: 1 },
    ];
    const anchorDoc = buildDoc({
      src: PNG,
      width: 100,
      height: 100,
      rId: 'rId1',
      wrapType: 'tight',
      displayMode: 'float',
      cssFloat: 'left',
      wrapText: 'right',
      wrapPolygon: polygon,
      position: {
        horizontal: { relativeTo: 'column', posOffset: 111 },
        vertical: { relativeTo: 'paragraph', posOffset: 222 },
      },
    });
    const next = runCommand(anchorDoc, imagePos(anchorDoc), 'squareLeft');
    const attrs = next.nodeAt(imagePos(next))?.attrs;
    expect(attrs?.wrapType).toBe('tight');
    expect(attrs?.wrapPolygon).toEqual(polygon);
    expect(imageXml(next)).toContain('<wp:wrapPolygon');
  });
});

describe('command preconditions', () => {
  test('returns false when no image node sits at that position', () => {
    const doc = schema.nodes.doc.create({}, [
      schema.nodes.paragraph.create({}, [schema.text('no image here')]),
    ]);
    const state = EditorState.create({ doc });
    const handled = setImageWrapType(1, 'square')(state, () => {});
    expect(handled).toBe(false);
  });

  test('inline → inline is a handled no-op that leaves the doc untouched', () => {
    // A freshly inserted image has `cssFloat: null`, an image loaded from a
    // DOCX has `cssFloat: 'none'` — both are already inline, so re-picking
    // "In Line with Text" from the toolbar must not dispatch (an extra
    // transaction would push an empty undo stop and mark the doc dirty).
    for (const cssFloat of [null, 'none'] as const) {
      const inlineDoc = buildDoc({
        src: PNG,
        width: 10,
        height: 10,
        wrapType: 'inline',
        displayMode: 'inline',
        cssFloat,
      });
      const pos = imagePos(inlineDoc);
      let dispatched = 0;
      const state = EditorState.create({ doc: inlineDoc });
      const handled = setImageWrapType(pos, 'inline')(state, () => {
        dispatched += 1;
      });
      expect(handled).toBe(true);
      expect(dispatched, `cssFloat=${cssFloat} must not dispatch`).toBe(0);
    }
  });

  test('re-picking the current anchor layout dispatches nothing', () => {
    const anchorDoc = buildDoc({
      src: PNG,
      width: 10,
      height: 10,
      wrapType: 'square',
      displayMode: 'float',
      cssFloat: 'left',
      wrapText: 'right',
      distTop: 3,
      position: {
        horizontal: { relativeTo: 'column', posOffset: 100 },
        vertical: { relativeTo: 'paragraph', posOffset: 200 },
      },
    });
    const state = EditorState.create({ doc: anchorDoc });
    let dispatched = 0;
    setImageWrapType(imagePos(anchorDoc), 'square')(state, () => {
      dispatched += 1;
    });
    expect(dispatched).toBe(0);
  });
});
