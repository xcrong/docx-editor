/**
 * Regression (#174, #103 follow-up): the header/footer band clip must be
 * suppressed for *any* out-of-flow object in the HF content, not just a
 * floating text box. A page-anchored image run, a floating table (`<w:tblpPr>`)
 * and an anchored block image all anchor to the page/margin and can sit far
 * outside the band — clipping the band cuts them off. Plain in-flow content
 * keeps the clip (maxHeight + overflow hidden), so the band contract holds.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { renderPage } from '../renderPage';
import {
  hasHeaderFooterOutOfFlowContent,
  type HeaderFooterContent,
} from '../renderPage/headerFooter';
import type {
  FlowBlock,
  ImageBlock,
  ImageRun,
  Measure,
  Page,
  ParagraphBlock,
  ParagraphMeasure,
  TableBlock,
  TableMeasure,
  TextBoxBlock,
  TextBoxMeasure,
} from '../../layout-engine/types';
import type { RenderContext } from '../renderPage';

beforeAll(() => GlobalRegistrator.register());
afterAll(() => GlobalRegistrator.unregister());

const ctx: RenderContext = { pageNumber: 1, totalPages: 1, section: 'body', contentWidth: 600 };
const page: Page = {
  number: 1,
  fragments: [],
  margins: { top: 102, right: 72, bottom: 72, left: 72 },
  size: { w: 744, h: 1123 },
};

// headerDistance/footerDistance default to 48, so the bands are:
// header: max(102 - 48, 48) = 54, footer: max(72 - 48, 48) = 48.
const HEADER_BAND = 54;
const FOOTER_BAND = 48;

const TEXT = 'CONFIDENTIAL';
const PARA_HEIGHT = 18;

const paragraphMeasure: ParagraphMeasure = {
  kind: 'paragraph',
  lines: [
    {
      fromRun: 0,
      fromChar: 0,
      toRun: 0,
      toChar: TEXT.length,
      width: 90,
      ascent: 12,
      descent: 4,
      lineHeight: PARA_HEIGHT,
    },
  ],
  totalHeight: PARA_HEIGHT,
};

function textParagraph(extraRuns: ParagraphBlock['runs'] = []): ParagraphBlock {
  return {
    kind: 'paragraph',
    id: 'p-hf',
    runs: [{ kind: 'text', text: TEXT }, ...extraRuns],
  };
}

/** Anchored image run: page-centered, so it lands ~page middle, far below the band. */
const anchoredImageRun: ImageRun = {
  kind: 'image',
  src: 'watermark.png',
  width: 120,
  height: 120,
  wrapType: 'behind',
  displayMode: 'float',
  position: {
    horizontal: { relativeTo: 'page', align: 'center' },
    vertical: { relativeTo: 'page', align: 'center' },
  },
};

const floatingTableBlock: TableBlock = {
  kind: 'table',
  id: 't-hf',
  rows: [],
  floating: { vertAnchor: 'page', horzAnchor: 'page', tblpY: 500, tblpX: 40 },
};
const floatingTableMeasure: TableMeasure = {
  kind: 'table',
  rows: [],
  columnWidths: [200],
  totalWidth: 200,
  totalHeight: 30,
};

const anchoredImageBlock: ImageBlock = {
  kind: 'image',
  id: 'img-hf',
  src: 'letterhead.png',
  width: 140,
  height: 140,
  anchor: { isAnchored: true, offsetH: 0, offsetV: 460, behindDoc: true },
};
const anchoredImageMeasure: Measure = { kind: 'image', width: 140, height: 140 };

/** Only the in-flow band counts towards `visualBottom` — it fits the band, so
 *  without the out-of-flow exemption the header/footer would clip. */
function hfContent(blocks: FlowBlock[], measures: Measure[]): HeaderFooterContent {
  return {
    blocks,
    measures,
    height: PARA_HEIGHT,
    flowHeight: PARA_HEIGHT,
    visualTop: 0,
    visualBottom: PARA_HEIGHT,
  };
}

function headerWith(blocks: FlowBlock[], measures: Measure[]): HTMLElement {
  const el = renderPage(page, ctx, { document, headerContent: hfContent(blocks, measures) });
  return el.querySelector<HTMLElement>('.layout-page-header')!;
}

function footerWith(blocks: FlowBlock[], measures: Measure[]): HTMLElement {
  const el = renderPage(page, ctx, { document, footerContent: hfContent(blocks, measures) });
  return el.querySelector<HTMLElement>('.layout-page-footer')!;
}

function expectUnclipped(band: HTMLElement): void {
  expect(band.style.overflow).not.toBe('hidden');
  expect(band.style.maxHeight).toBe('');
}

describe('header/footer band clipping for out-of-flow content (#174)', () => {
  test('header with a page-anchored image run is not clipped', () => {
    const header = headerWith([textParagraph([anchoredImageRun])], [paragraphMeasure]);
    expectUnclipped(header);
    // The anchored run was extracted to the floating-image layer and painted.
    expect(header.querySelector('img')).not.toBeNull();
  });

  test('header with a floating table is not clipped', () => {
    const header = headerWith(
      [textParagraph(), floatingTableBlock],
      [paragraphMeasure, floatingTableMeasure]
    );
    expectUnclipped(header);
  });

  test('header with an anchored block image is not clipped', () => {
    const header = headerWith(
      [textParagraph(), anchoredImageBlock],
      [paragraphMeasure, anchoredImageMeasure]
    );
    expectUnclipped(header);
  });

  test('footer with a page-anchored image run is not clipped', () => {
    const footer = footerWith([textParagraph([anchoredImageRun])], [paragraphMeasure]);
    expectUnclipped(footer);
    expect(footer.querySelector('img')).not.toBeNull();
  });

  test('footer with a floating table is not clipped', () => {
    const footer = footerWith(
      [textParagraph(), floatingTableBlock],
      [paragraphMeasure, floatingTableMeasure]
    );
    expectUnclipped(footer);
  });

  test('footer with an anchored block image is not clipped', () => {
    const footer = footerWith(
      [textParagraph(), anchoredImageBlock],
      [paragraphMeasure, anchoredImageMeasure]
    );
    expectUnclipped(footer);
  });

  test('plain text header still clips to the band (maxHeight + overflow hidden)', () => {
    const header = headerWith([textParagraph()], [paragraphMeasure]);
    expect(header.style.overflow).toBe('hidden');
    expect(header.style.maxHeight).toBe(`${HEADER_BAND}px`);
  });

  test('plain text footer still clips to the band (maxHeight + overflow hidden)', () => {
    const footer = footerWith([textParagraph()], [paragraphMeasure]);
    expect(footer.style.overflow).toBe('hidden');
    expect(footer.style.maxHeight).toBe(`${FOOTER_BAND}px`);
  });
});

describe('hasHeaderFooterOutOfFlowContent (#174)', () => {
  const inlineBox: TextBoxBlock = {
    kind: 'textBox',
    id: 'tb-inline',
    width: 200,
    height: 20,
    content: [],
    displayMode: 'inline',
  };
  const inlineBoxMeasure: TextBoxMeasure = {
    kind: 'textBox',
    width: 200,
    height: 20,
    innerMeasures: [],
  };
  const inlineImageRun: ImageRun = {
    kind: 'image',
    src: 'inline.png',
    width: 40,
    height: 40,
    wrapType: 'inline',
    displayMode: 'inline',
  };
  const flowImageBlock: ImageBlock = {
    kind: 'image',
    id: 'img-flow',
    src: 'flow.png',
    width: 40,
    height: 40,
  };

  test('flags floating text box, floating table, anchored block image, floating image run', () => {
    expect(
      hasHeaderFooterOutOfFlowContent({
        blocks: [{ ...inlineBox, displayMode: 'float' }],
        measures: [inlineBoxMeasure],
        height: 20,
      })
    ).toBe(true);
    expect(
      hasHeaderFooterOutOfFlowContent(hfContent([floatingTableBlock], [floatingTableMeasure]))
    ).toBe(true);
    expect(
      hasHeaderFooterOutOfFlowContent(hfContent([anchoredImageBlock], [anchoredImageMeasure]))
    ).toBe(true);
    expect(
      hasHeaderFooterOutOfFlowContent(
        hfContent([textParagraph([anchoredImageRun])], [paragraphMeasure])
      )
    ).toBe(true);
  });

  test('ignores in-flow content and skip blocks', () => {
    expect(hasHeaderFooterOutOfFlowContent(hfContent([inlineBox], [inlineBoxMeasure]))).toBe(false);
    expect(hasHeaderFooterOutOfFlowContent(hfContent([textParagraph()], [paragraphMeasure]))).toBe(
      false
    );
    expect(
      hasHeaderFooterOutOfFlowContent(
        hfContent([textParagraph([inlineImageRun])], [paragraphMeasure])
      )
    ).toBe(false);
    expect(
      hasHeaderFooterOutOfFlowContent(
        hfContent([flowImageBlock], [{ kind: 'image', width: 40, height: 40 }])
      )
    ).toBe(false);
    expect(
      hasHeaderFooterOutOfFlowContent(
        hfContent([{ kind: 'pageBreak', id: 'pb' }], [{ kind: 'pageBreak' }])
      )
    ).toBe(false);
    expect(hasHeaderFooterOutOfFlowContent(undefined)).toBe(false);
  });
});
