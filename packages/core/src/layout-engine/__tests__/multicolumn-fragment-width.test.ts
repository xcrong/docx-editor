/**
 * Issue #173: the column count must reach the geometry the paginator writes
 * into each fragment. `layoutParagraph` used to be handed the section's full
 * `contentWidth`, so every paragraph fragment in a multi-column section was
 * recorded at the whole content width — the painter then centers / right-aligns
 * / justifies against that width and overflows into the neighbouring column,
 * and caret/selection rects assume the same wrong width.
 */

import { describe, test, expect } from 'bun:test';
import { layoutDocument } from '../index';
import type { FlowBlock, ParagraphFragment, SectionBreakBlock } from '../types';
import {
  makeLine,
  makeLayoutOptions,
  makeParagraphBlock,
  makeParagraphMeasure,
} from '../integration/helpers';

// US Letter (816) with 96/96 margins → 624px content area.
const CONTENT_WIDTH = 624;
// (624 - 48) / 2 = 288px per column.
const COLUMN_WIDTH = 288;

const TWO_COLUMNS = { count: 2, gap: 48 };

function singleLine(id: number, text: string) {
  return {
    block: makeParagraphBlock(id, text, 0),
    measure: makeParagraphMeasure([makeLine(0, 0, 0, text.length, 50, 20)]),
  };
}

describe('multi-column fragment width (#173)', () => {
  test('a paragraph in a 2-column section is laid out at the column width', () => {
    const p = singleLine(0, 'Hello');
    const layout = layoutDocument(
      [p.block],
      [p.measure],
      makeLayoutOptions({ columns: TWO_COLUMNS })
    );

    const fragment = layout.pages[0].fragments[0] as ParagraphFragment;
    expect(fragment.x).toBe(96);
    expect(fragment.width).toBe(COLUMN_WIDTH);
  });

  test('an empty paragraph in a 2-column section also takes the column width', () => {
    const p = singleLine(0, '');
    const layout = layoutDocument(
      [p.block],
      [p.measure],
      makeLayoutOptions({ columns: TWO_COLUMNS })
    );

    const fragment = layout.pages[0].fragments[0] as ParagraphFragment;
    expect(fragment.width).toBe(COLUMN_WIDTH);
  });

  test('each section uses its own column width after a continuous column-count change', () => {
    const first = singleLine(0, 'two-column body');
    const sectionBreak: SectionBreakBlock = {
      kind: 'sectionBreak',
      id: 1,
      type: 'continuous',
      columns: TWO_COLUMNS,
    };
    const second = singleLine(2, 'single-column tail');

    const blocks: FlowBlock[] = [first.block, sectionBreak, second.block];
    const layout = layoutDocument(
      blocks,
      [first.measure, { kind: 'sectionBreak' } as never, second.measure],
      // The trailing section is single-column, so `columns` (the final
      // section's layout) stays undefined.
      makeLayoutOptions({ columns: undefined })
    );

    const fragments = layout.pages[0].fragments.filter(
      (f): f is ParagraphFragment => f.kind === 'paragraph'
    );
    const multiCol = fragments.find((f) => f.blockId === 0)!;
    const singleCol = fragments.find((f) => f.blockId === 2)!;

    expect(multiCol.width).toBe(COLUMN_WIDTH);
    expect(singleCol.x).toBe(96);
    expect(singleCol.width).toBe(CONTENT_WIDTH);
  });

  test('a single-column section keeps the full content width', () => {
    const p = singleLine(0, 'Hello');
    const layout = layoutDocument([p.block], [p.measure], makeLayoutOptions());

    const fragment = layout.pages[0].fragments[0] as ParagraphFragment;
    expect(fragment.width).toBe(CONTENT_WIDTH);
  });
});
