/**
 * T34 — the deleted-paragraph marker must reach the DOM on the incremental paint
 * path, and only its own page may repaint.
 *
 * Toggling a paragraph-mark revision (accept/reject of `pPrDel`, suggesting-mode
 * Backspace at a paragraph start) leaves measured geometry untouched, so the
 * `Page` a fragment lives on is byte-identical before and after. The page
 * fingerprint used to hash fragment geometry only, so in a virtualized (>= 8
 * page) document the changed page compared equal to its stale self and the
 * incremental path skipped it — the pilcrow never appeared until something else
 * happened to move. The fingerprint now folds in the block's paint-only revision
 * state, which repaints exactly that page (kind stays `incremental`, not `full`).
 */

import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type {
  FlowBlock,
  Measure,
  Page,
  ParagraphBlock,
  ParagraphFragment,
  ParagraphMeasure,
} from '../../layout-engine/types';
import { buildBlockLookup } from '../index';
import { renderPages, renderAllPagesNow } from '../renderPage';
import { revisionPaintSignature } from '../renderPage/virtualization';

let originalGetContext: typeof HTMLCanvasElement.prototype.getContext | undefined;
let originalIntersectionObserver: typeof globalThis.IntersectionObserver | undefined;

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
  originalIntersectionObserver = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof globalThis.IntersectionObserver;
});

afterAll(() => {
  if (originalGetContext) HTMLCanvasElement.prototype.getContext = originalGetContext;
  globalThis.IntersectionObserver = originalIntersectionObserver!;
  GlobalRegistrator.unregister();
});

const PAGE_COUNT = 12;

function paragraphBlock(id: string, attrs: ParagraphBlock['attrs'] = {}): ParagraphBlock {
  return {
    kind: 'paragraph',
    id,
    runs: [{ kind: 'text', text: `page ${id}`, fontFamily: 'Arial', fontSize: 11 }],
    attrs: { defaultFontSize: 11, defaultFontFamily: 'Arial', ...attrs },
    pmStart: 1,
    pmEnd: 9,
  };
}

function paragraphMeasure(): ParagraphMeasure {
  return {
    kind: 'paragraph',
    lines: [
      {
        fromRun: 0,
        fromChar: 0,
        toRun: 0,
        toChar: 5,
        width: 40,
        ascent: 10,
        descent: 3,
        lineHeight: 16,
      },
    ],
    totalHeight: 16,
  };
}

/** One paragraph per page, geometry identical whether or not a marker is set. */
function makeDoc(withPPrDel = false): { pages: Page[]; blocks: FlowBlock[]; measures: Measure[] } {
  const blocks: FlowBlock[] = [];
  const measures: Measure[] = [];
  const pages: Page[] = [];
  for (let i = 0; i < PAGE_COUNT; i++) {
    const id = `b${i}`;
    // Page index 2 (third page) is the one whose paragraph mark gets deleted.
    const marker = withPPrDel && i === 2;
    blocks.push(
      paragraphBlock(
        id,
        marker ? { pPrDel: { revisionId: 90210, author: 'Jane', date: null } } : {}
      )
    );
    measures.push(paragraphMeasure());
    const fragment: ParagraphFragment = {
      kind: 'paragraph',
      blockId: id,
      x: 0,
      y: 0,
      width: 400,
      height: 16,
      fromLine: 0,
      toLine: 1,
      pmStart: 1,
      pmEnd: 9,
    };
    pages.push({
      number: i + 1,
      fragments: [fragment],
      margins: { top: 54, right: 36, bottom: 52, left: 54 },
      size: { w: 816, h: 1056 },
    });
  }
  return { pages, blocks, measures };
}

/** Target page's content element (pages are appended in order). */
function pageContent(container: HTMLElement, pageIndex: number): HTMLElement {
  const shells = Array.from(container.children) as HTMLElement[];
  return shells[pageIndex].querySelector<HTMLElement>('.layout-page-content')!;
}

describe('pPrDel marker repaint on the incremental paint path (T34)', () => {
  test('toggling pPrDel repaints only its own page, honouring the incremental kind', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const before = makeDoc(false);
    const first = renderPages(before.pages, container, {
      document,
      blockLookup: buildBlockLookup(before.blocks, before.measures),
    });
    expect(first).toBe('full');
    renderAllPagesNow(container);
    expect(pageContent(container, 2).querySelector('.layout-revision-pmark-glyph')).toBeNull();

    // Same geometry, one paragraph mark now carries pPrDel (T27-03 painter
    // contract: pilcrow glyph + margin bar + revision triple).
    const after = makeDoc(true);
    const second = renderPages(after.pages, container, {
      document,
      blockLookup: buildBlockLookup(after.blocks, after.measures),
    });
    // No full rebuild: the marker toggle repaints one page, not the document.
    expect(second).toBe('incremental');

    const glyph = pageContent(container, 2).querySelector<HTMLElement>(
      '.layout-revision-pmark-glyph'
    );
    expect(glyph).not.toBeNull();
    expect(glyph!.textContent).toBe('¶');
    expect(glyph!.dataset.revisionId).toBe('90210');
    expect(glyph!.dataset.revisionAuthor).toBe('Jane');
    // Untouched pages keep their previous DOM (no needless repaint).
    expect(pageContent(container, 1).querySelector('.layout-revision-pmark-glyph')).toBeNull();

    container.remove();
  });

  test('clearing the marker also repaints the page (reject/accept path)', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const withMarker = makeDoc(true);
    renderPages(withMarker.pages, container, {
      document,
      blockLookup: buildBlockLookup(withMarker.blocks, withMarker.measures),
    });
    renderAllPagesNow(container);
    expect(pageContent(container, 2).querySelector('.layout-revision-pmark-glyph')).not.toBeNull();

    const cleared = makeDoc(false);
    const kind = renderPages(cleared.pages, container, {
      document,
      blockLookup: buildBlockLookup(cleared.blocks, cleared.measures),
    });
    expect(kind).toBe('incremental');
    expect(pageContent(container, 2).querySelector('.layout-revision-pmark-glyph')).toBeNull();

    container.remove();
  });
});

describe('revisionPaintSignature covers the painted revision state', () => {
  test('empty for a block with no revision state (fingerprint stays minimal)', () => {
    expect(revisionPaintSignature(paragraphBlock('b0'))).toBe('');
  });

  test('pPrIns / pPrDel / move pairs and property histories each change the signature', () => {
    const base = revisionPaintSignature(paragraphBlock('b0'));
    const variants: Array<ParagraphBlock['attrs']> = [
      { pPrIns: { revisionId: 1, author: 'Jane', date: null } },
      { pPrDel: { revisionId: 1, author: 'Jane', date: null } },
      { pPrMoveFrom: { revisionId: 1, author: 'Jane', date: null } },
      { pPrMoveTo: { revisionId: 1, author: 'Jane', date: null } },
      { pPrChange: [{ type: 'paragraphPropertyChange', info: { id: 2, author: 'Jane' } }] },
      {
        paraRPrChange: [{ type: 'paragraphMarkPropertyChange', info: { id: 3, author: 'Jane' } }],
      },
      { sectPrChange: { type: 'sectionPropertyChange', info: { id: 4, author: 'Jane' } } },
    ];
    const seen = new Set([base]);
    for (const attrs of variants) {
      const sig = revisionPaintSignature(paragraphBlock('b0', attrs));
      expect(sig).not.toBe('');
      expect(sig).not.toBe(base);
      seen.add(sig);
    }
    // Each variant is distinguishable — a swap between two markers repaints.
    expect(seen.size).toBe(variants.length + 1);
  });

  test('a different author for the same revision id changes the signature', () => {
    const jane = revisionPaintSignature(
      paragraphBlock('b0', { pPrDel: { revisionId: 5, author: 'Jane', date: null } })
    );
    const john = revisionPaintSignature(
      paragraphBlock('b0', { pPrDel: { revisionId: 5, author: 'John', date: null } })
    );
    expect(jane).not.toBe(john);
  });
});
