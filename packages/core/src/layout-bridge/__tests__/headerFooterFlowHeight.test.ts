/**
 * Unit tests for contributesToHeaderFooterFlowHeight (issue #705) and the
 * shared out-of-flow predicate that keeps the flow height, the visual bounds
 * cursor and the painter's stacking in lockstep (issue #175).
 *
 * Only IN-FLOW header/footer content grows the band that pushes the body
 * margin. Anchored / floating objects (page or margin-anchored shapes, e.g. a
 * letterhead, a `<w:tblpPr>` floating table) are positioned on the page and
 * must NOT contribute.
 */

import { describe, test, expect } from 'bun:test';
import {
  contributesToHeaderFooterFlowHeight,
  calculateHeaderFooterVisualBounds,
} from '../headerFooterLayout';
import type {
  FlowBlock,
  ImageBlock,
  Measure,
  ParagraphBlock,
  TableBlock,
  TextBoxBlock,
} from '../../layout-engine/types';

const paragraph: ParagraphBlock = {
  kind: 'paragraph',
  id: 'p',
  runs: [{ kind: 'text', text: 'hi' }],
};

const table: FlowBlock = { kind: 'table', id: 't', rows: [] };

/** A `<w:tblpPr>` table: positioned at (tblpX, tblpY), not on the flow cursor. */
const floatingTable: TableBlock = {
  kind: 'table',
  id: 'ft',
  rows: [],
  floating: { vertAnchor: 'page', horzAnchor: 'page', tblpX: 10, tblpY: 200 },
};

function image(anchored: boolean): ImageBlock {
  return {
    kind: 'image',
    id: 'img',
    src: 'logo.png',
    width: 100,
    height: 50,
    anchor: anchored ? { isAnchored: true } : undefined,
  };
}

function textBox(displayMode: TextBoxBlock['displayMode']): TextBoxBlock {
  return { kind: 'textBox', id: 'tb', width: 200, height: 400, content: [], displayMode };
}

describe('contributesToHeaderFooterFlowHeight', () => {
  test('paragraphs and tables always count', () => {
    expect(contributesToHeaderFooterFlowHeight(paragraph)).toBe(true);
    expect(contributesToHeaderFooterFlowHeight(table)).toBe(true);
  });

  test('inline images count; anchored images do not', () => {
    expect(contributesToHeaderFooterFlowHeight(image(false))).toBe(true);
    expect(contributesToHeaderFooterFlowHeight(image(true))).toBe(false);
  });

  test('inline text boxes count; floating text boxes do not', () => {
    expect(contributesToHeaderFooterFlowHeight(textBox('inline'))).toBe(true);
    expect(contributesToHeaderFooterFlowHeight(textBox(undefined))).toBe(true);
    // A page-anchored letterhead text box (the #705 trigger).
    expect(contributesToHeaderFooterFlowHeight(textBox('float'))).toBe(false);
    // A wrap-type float whose `displayMode` was left at the PM default is
    // still a positioned object, not in-flow content.
    expect(contributesToHeaderFooterFlowHeight({ ...textBox('inline'), wrapType: 'square' })).toBe(
      false
    );
  });

  test('topAndBottom (block) text boxes reserve a band and still count (#175)', () => {
    // The painter stacks it and the visual bounds advance the cursor for it, so
    // the band must count it too — otherwise the painted content overflows the
    // band (the #705/#735 overlap failure mode).
    expect(contributesToHeaderFooterFlowHeight(textBox('block'))).toBe(true);
  });

  test('floating tables do not count; inline tables do (#175)', () => {
    // A `<w:tblpPr>` table paints at (tblpX, tblpY) and does not advance the
    // painter's cursor, so it must not grow the band either.
    expect(contributesToHeaderFooterFlowHeight(floatingTable)).toBe(false);
    expect(contributesToHeaderFooterFlowHeight(table)).toBe(true);
  });

  test('structural breaks never count', () => {
    expect(contributesToHeaderFooterFlowHeight({ kind: 'pageBreak', id: 'pb' } as FlowBlock)).toBe(
      false
    );
    expect(contributesToHeaderFooterFlowHeight({ kind: 'sectionBreak' } as FlowBlock)).toBe(false);
  });
});

/**
 * The header *container* height (and therefore the hover-highlight box) comes
 * from `visualBottom`. A floating box must extend the bounds (so it isn't
 * clipped) WITHOUT advancing the in-flow cursor — otherwise the box reads
 * taller than the painted content. Mirrors the painter (#705/#729).
 */
describe('calculateHeaderFooterVisualBounds — floating text box', () => {
  const para = (h: number): { block: ParagraphBlock; measure: Measure } => ({
    block: { kind: 'paragraph', id: 'p', runs: [] },
    measure: { kind: 'paragraph', lines: [], totalHeight: h },
  });
  const tb = (
    h: number,
    displayMode: TextBoxBlock['displayMode']
  ): { block: TextBoxBlock; measure: Measure } => ({
    block: { kind: 'textBox', id: 'tb', width: 200, height: h, content: [], displayMode },
    measure: { kind: 'textBox', width: 200, height: h, innerMeasures: [] },
  });
  const metrics = {
    section: 'header' as const,
    pageSize: { w: 744, h: 1123 },
    margins: { top: 102, right: 72, bottom: 72, left: 72, header: 48, footer: 48 },
  };
  const bounds = (items: Array<{ block: FlowBlock; measure: Measure }>) => {
    const blocks = items.map((i) => i.block);
    const measures = items.map((i) => i.measure);
    const total = measures.reduce(
      (s, m) => s + (m.kind === 'paragraph' ? m.totalHeight : m.kind === 'textBox' ? m.height : 0),
      0
    );
    return calculateHeaderFooterVisualBounds(blocks, measures, total, metrics);
  };

  test('a leading float does not push the in-flow extent down', () => {
    // float(33) first + three 18px paragraphs. The float must not advance the
    // cursor: visualBottom = in-flow extent 54, NOT the stacked total 87.
    const items = [tb(33, 'float'), para(18), para(18), para(18)];
    expect(bounds(items).visualBottom).toBe(54);
  });

  test('inline / topAndBottom boxes still advance (stacked extent)', () => {
    expect(bounds([tb(33, 'inline'), para(18)]).visualBottom).toBe(51);
    expect(bounds([tb(33, 'block'), para(18)]).visualBottom).toBe(51);
  });

  test('a tall float still extends the bounds so it is not clipped', () => {
    // A 400px float after an 18px paragraph: it does not advance the cursor, but
    // its extent (18..418, at the current cursor) still grows visualBottom so
    // the container is tall enough to show it (the #705 letterhead case).
    expect(bounds([para(18), tb(400, 'float')]).visualBottom).toBe(418);
  });
});

describe('calculateHeaderFooterVisualBounds — anchored image block', () => {
  const para = (h: number): { block: ParagraphBlock; measure: Measure } => ({
    block: { kind: 'paragraph', id: 'p', runs: [] },
    measure: { kind: 'paragraph', lines: [], totalHeight: h },
  });
  const img = (h: number, anchored: boolean): { block: ImageBlock; measure: Measure } => ({
    block: {
      kind: 'image',
      id: 'img',
      src: 'logo.png',
      width: 100,
      height: h,
      anchor: anchored ? { isAnchored: true } : undefined,
    },
    measure: { kind: 'image', width: 100, height: h },
  });
  const metrics = {
    section: 'header' as const,
    pageSize: { w: 744, h: 1123 },
    margins: { top: 102, right: 72, bottom: 72, left: 72, header: 48, footer: 48 },
  };
  const bounds = (items: Array<{ block: FlowBlock; measure: Measure }>) => {
    const blocks = items.map((i) => i.block);
    const measures = items.map((i) => i.measure);
    const total = measures.reduce(
      (s, m) =>
        s +
        (m.kind === 'paragraph'
          ? m.totalHeight
          : m.kind === 'image'
            ? m.height
            : m.kind === 'textBox'
              ? m.height
              : 0),
      0
    );
    return calculateHeaderFooterVisualBounds(blocks, measures, total, metrics);
  };

  test('anchored image does not advance the cursor', () => {
    // anchored(100) + para(18): visualBottom = 100 (float extent), not 118.
    expect(bounds([img(100, true), para(18)]).visualBottom).toBe(100);
  });

  test('inline image still advances (stacked extent)', () => {
    expect(bounds([img(100, false), para(18)]).visualBottom).toBe(118);
  });
});

/**
 * A floating table is positioned, not in-flow: the visual bounds must match the
 * painter, which stacks following blocks as if the table weren't there (#175,
 * `renderHeaderFooterContent`). Flow height, bounds and painter now read one
 * shared predicate (`isHeaderFooterInFlowBlock`).
 */
describe('calculateHeaderFooterVisualBounds — floating table', () => {
  const para = (h: number): { block: ParagraphBlock; measure: Measure } => ({
    block: { kind: 'paragraph', id: 'p', runs: [] },
    measure: { kind: 'paragraph', lines: [], totalHeight: h },
  });
  const tbl = (h: number, floating: boolean): { block: TableBlock; measure: Measure } => ({
    block: floating
      ? { kind: 'table', id: 'ft', rows: [], floating: floatingTable.floating }
      : { kind: 'table', id: 't', rows: [] },
    measure: {
      kind: 'table',
      rows: [{ height: h, cells: [] }],
      columnWidths: [200],
      totalWidth: 200,
      totalHeight: h,
    },
  });
  const metrics = {
    section: 'header' as const,
    pageSize: { w: 744, h: 1123 },
    margins: { top: 102, right: 72, bottom: 72, left: 72, header: 48, footer: 48 },
  };
  const bounds = (items: Array<{ block: FlowBlock; measure: Measure }>) => {
    const blocks = items.map((i) => i.block);
    const measures = items.map((i) => i.measure);
    return calculateHeaderFooterVisualBounds(
      blocks,
      measures,
      measures.reduce(
        (s, m) =>
          s + (m.kind === 'paragraph' ? m.totalHeight : m.kind === 'table' ? m.totalHeight : 0),
        0
      ),
      metrics
    );
  };

  test('a floating table does not advance the cursor', () => {
    // float table(100) + para(18): visualBottom = 100 (float extent at the
    // cursor), not 118.
    expect(bounds([tbl(100, true), para(18)]).visualBottom).toBe(100);
  });

  test('an inline table still advances (stacked extent)', () => {
    expect(bounds([tbl(100, false), para(18)]).visualBottom).toBe(118);
  });

  test('inline-only content: visualBottom equals the in-flow band height', () => {
    // The consistency invariant — every block the flow-height predicate counts
    // is exactly a block that advances the bounds cursor.
    const items = [para(18), tbl(40, false), para(18)];
    const flowHeight = items.reduce((s, i) => {
      if (!contributesToHeaderFooterFlowHeight(i.block)) return s;
      const m = i.measure;
      return s + (m.kind === 'paragraph' ? m.totalHeight : m.kind === 'table' ? m.totalHeight : 0);
    }, 0);
    expect(bounds(items).visualBottom).toBe(flowHeight);
    expect(flowHeight).toBe(76);
  });
});
