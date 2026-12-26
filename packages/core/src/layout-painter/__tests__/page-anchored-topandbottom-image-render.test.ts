/**
 * A `topAndBottom` image anchored to the page/margin is painted at its resolved
 * anchor (out of paragraph flow) and reserves a full-width band — the same
 * treatment a page-pinned `topAndBottom` text box gets. The reserved band top
 * and the painted image top must come from the same vertical resolver.
 */

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type {
  Page,
  ParagraphBlock,
  ParagraphFragment,
  ParagraphMeasure,
} from '../../layout-engine/types';
import { pageGeometryFromPage, resolveAnchoredObjectVerticalTop } from '../anchoredObjectPosition';
import { renderPage } from '../renderPage';

let originalGetContext: typeof HTMLCanvasElement.prototype.getContext | undefined;

beforeAll(() => {
  GlobalRegistrator.register();
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function getContext(type: string) {
    if (type === '2d') {
      return {
        font: '',
        measureText: (text: string) => ({ width: text.length * 7 }),
      } as unknown as CanvasRenderingContext2D;
    }
    return null;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

afterAll(() => {
  if (originalGetContext) {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  }
  GlobalRegistrator.unregister();
});

const pageAnchoredImage = {
  kind: 'image' as const,
  src: 'data:image/png;base64,synthetic',
  width: 200,
  height: 100,
  wrapType: 'topAndBottom',
  displayMode: 'block' as const,
  distTop: 10,
  distBottom: 20,
  position: {
    horizontal: { relativeTo: 'column', align: 'center' },
    vertical: { relativeTo: 'page', posOffset: 0 },
  },
};

const page: Page = {
  number: 1,
  fragments: [],
  margins: { top: 50, right: 50, bottom: 50, left: 50 },
  size: { w: 600, h: 800 },
};

function renderAnchoredImagePage() {
  const block: ParagraphBlock = {
    kind: 'paragraph',
    id: 'p1',
    runs: [
      pageAnchoredImage,
      {
        kind: 'text',
        text: 'Body text flows below the pinned image band.',
        fontSize: 11,
        fontFamily: 'Calibri',
      },
    ],
  };
  const measure: ParagraphMeasure = {
    kind: 'paragraph',
    lines: [
      {
        fromRun: 0,
        fromChar: 0,
        toRun: 1,
        toChar: block.runs[1].kind === 'text' ? block.runs[1].text.length : 0,
        width: 200,
        ascent: 14,
        descent: 4,
        lineHeight: 18,
      },
    ],
    totalHeight: 18,
  };
  const fragment: ParagraphFragment = {
    kind: 'paragraph',
    blockId: 'p1',
    x: 50,
    y: 50,
    width: 500,
    height: measure.totalHeight,
    fromLine: 0,
    toLine: measure.lines.length,
  };
  page.fragments = [fragment];

  return renderPage(
    page,
    { pageNumber: 1, totalPages: 1, section: 'body' },
    { document, blockLookup: new Map([['p1', { block, measure }]]) }
  );
}

describe('page-anchored topAndBottom image painting', () => {
  test('the image is painted at the resolved anchor, not in flow', () => {
    const el = renderAnchoredImagePage();

    // Out of paragraph flow: no block-image element, one floating-layer image.
    expect(el.querySelectorAll('.layout-block-image').length).toBe(0);
    expect(el.querySelectorAll('.layout-page-floating-image').length).toBe(1);

    const floatItem = el.querySelector<HTMLElement>('.layout-page-floating-image');
    expect(floatItem).toBeTruthy();
    expect(floatItem!.dataset.wrapType).toBe('topAndBottom');

    // The measure pipeline reserves the band from `resolveAnchoredObjectVerticalTop`
    // (clamped at the content edge); the painter must place the image at that
    // same resolved top, or the reserved band and the image diverge.
    const resolvedTop = resolveAnchoredObjectVerticalTop(
      {
        width: pageAnchoredImage.width,
        height: pageAnchoredImage.height,
        position: pageAnchoredImage.position,
      },
      0,
      pageGeometryFromPage(page)
    );
    expect(parseFloat(floatItem!.style.top)).toBe(resolvedTop);
  });

  test('a paragraph-relative topAndBottom image still paints in flow', () => {
    const block: ParagraphBlock = {
      kind: 'paragraph',
      id: 'p1',
      runs: [
        {
          ...pageAnchoredImage,
          position: {
            horizontal: { relativeTo: 'column', align: 'center' },
            vertical: { relativeTo: 'paragraph', align: 'top' },
          },
        },
      ],
    };
    const measure: ParagraphMeasure = {
      kind: 'paragraph',
      lines: [
        {
          fromRun: 0,
          fromChar: 0,
          toRun: 0,
          toChar: 1,
          width: 200,
          ascent: 14,
          descent: 4,
          lineHeight: 120,
        },
      ],
      totalHeight: 120,
    };
    page.fragments = [
      {
        kind: 'paragraph',
        blockId: 'p1',
        x: 50,
        y: 50,
        width: 500,
        height: measure.totalHeight,
        fromLine: 0,
        toLine: measure.lines.length,
      },
    ];

    const el = renderPage(
      page,
      { pageNumber: 1, totalPages: 1, section: 'body' },
      { document, blockLookup: new Map([['p1', { block, measure }]]) }
    );

    expect(el.querySelectorAll('.layout-page-floating-image').length).toBe(0);
    expect(el.querySelectorAll('.layout-block-image').length).toBe(1);
  });
});
