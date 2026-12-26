/**
 * Regression (#175): a floating table (`<w:tblpPr>`) in a header/footer must
 * NOT advance the in-flow cursor. The `#382` painter already positioned
 * floating tables at (tblpX, tblpY) without stacking — but the flow-height
 * predicate and the visual bounds still treated every table as in-flow, so the
 * band grew and following blocks were measured below where they paint. Flow
 * height, bounds and painter now read one shared predicate
 * (`isHeaderFooterInFlowBlock`).
 *
 * Inline tables keep stacking on the cursor.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  renderHeaderFooterContent,
  type HeaderFooterContent,
  type HeaderFooterLayoutInfo,
} from '../renderPage/headerFooter';
import type {
  ParagraphBlock,
  ParagraphMeasure,
  TableBlock,
  TableMeasure,
} from '../../layout-engine/types';
import type { RenderContext } from '../renderPage';

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const ctx: RenderContext = { pageNumber: 1, totalPages: 1, section: 'body', contentWidth: 600 };
const layout: HeaderFooterLayoutInfo = {
  flowTop: 48,
  flowLeft: 72,
  contentWidth: 600,
  pageWidth: 744,
  pageHeight: 1123,
  margins: { top: 102, right: 72, bottom: 72, left: 72 },
};

const TABLE_HEIGHT = 120;
const PARA_HEIGHT = 18;

const paraMeasure: ParagraphMeasure = {
  kind: 'paragraph',
  lines: [
    {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: 11,
      width: 80,
      ascent: 12,
      descent: 4,
      lineHeight: PARA_HEIGHT,
    },
  ],
  totalHeight: PARA_HEIGHT,
};

function tableBlock(floating: boolean): TableBlock {
  return {
    kind: 'table',
    id: floating ? 'ft' : 't',
    columnWidths: [200],
    rows: [{ id: 0, cells: [{ id: 1, blocks: [{ kind: 'paragraph', id: 1, runs: [] }] }] }],
    // Page-relative anchor: tblpY 200 in page coords → 200 - flowTop(48) = 152.
    floating: floating
      ? { vertAnchor: 'page', horzAnchor: 'page', tblpX: 10, tblpY: 200 }
      : undefined,
  } as unknown as TableBlock;
}

const tableMeasure: TableMeasure = {
  kind: 'table',
  columnWidths: [200],
  totalWidth: 200,
  totalHeight: TABLE_HEIGHT,
  rows: [
    {
      height: TABLE_HEIGHT,
      cells: [
        {
          blocks: [
            {
              kind: 'paragraph',
              lines: paraMeasure.lines,
              totalHeight: TABLE_HEIGHT,
            },
          ],
          width: 200,
          height: TABLE_HEIGHT,
        },
      ],
    },
  ],
};

const paragraphBlock: ParagraphBlock = {
  kind: 'paragraph',
  id: 'p1',
  runs: [{ kind: 'text', text: 'AFTER TABLE' }],
};

function render(floating: boolean): number {
  const content: HeaderFooterContent = {
    blocks: [tableBlock(floating), paragraphBlock],
    measures: [tableMeasure, paraMeasure],
    height: TABLE_HEIGHT + PARA_HEIGHT,
    flowHeight: floating ? PARA_HEIGHT : TABLE_HEIGHT + PARA_HEIGHT,
    visualTop: 0,
    visualBottom: TABLE_HEIGHT + PARA_HEIGHT,
  };
  const el = renderHeaderFooterContent(content, ctx, { document }, layout);
  const para = Array.from(el.querySelectorAll<HTMLElement>('.layout-paragraph')).find((p) =>
    p.textContent?.includes('AFTER TABLE')
  )!;
  return Math.round(parseFloat(para.style.top));
}

describe('HF floating table does not advance the flow cursor (#175)', () => {
  test('floating table: following paragraph stays at the top (not pushed below it)', () => {
    expect(render(true)).toBe(0);
  });

  test('inline table still stacks: following paragraph is pushed below the table', () => {
    expect(render(false)).toBe(TABLE_HEIGHT);
  });
});
