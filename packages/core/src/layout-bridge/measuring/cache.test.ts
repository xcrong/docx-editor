/**
 * Regression: hashParagraphBlock used to ignore defaultFontSize/defaultFontFamily
 * on empty paragraphs. Two empty paragraphs with different default fonts hashed
 * to the same key, so the layout cache served a stale measurement and the caret
 * rendered at the previously cached size until typing forced a re-key.
 */

import { describe, test, expect } from 'bun:test';
import type { ParagraphBlock } from '../../layout-engine/types';
import { hashParagraphBlock } from './cache';

function emptyParagraph(attrs: Partial<ParagraphBlock['attrs']> = {}): ParagraphBlock {
  return {
    kind: 'paragraph',
    id: 'b1',
    runs: [],
    attrs: attrs as ParagraphBlock['attrs'],
    pmStart: 0,
    pmEnd: 2,
  };
}

describe('hashParagraphBlock', () => {
  test('empty paragraphs with different defaultFontSize produce different hashes', () => {
    const small = hashParagraphBlock(emptyParagraph({ defaultFontSize: 11 }));
    const large = hashParagraphBlock(emptyParagraph({ defaultFontSize: 48 }));
    expect(small).not.toBe(large);
  });

  test('empty paragraphs with different defaultFontFamily produce different hashes', () => {
    const inter = hashParagraphBlock(emptyParagraph({ defaultFontFamily: 'Inter' }));
    const georgia = hashParagraphBlock(emptyParagraph({ defaultFontFamily: 'Georgia' }));
    expect(inter).not.toBe(georgia);
  });

  test('two empty paragraphs with the same defaults still hash identically (cache stays useful)', () => {
    const a = hashParagraphBlock(
      emptyParagraph({ defaultFontSize: 11, defaultFontFamily: 'Inter' })
    );
    const b = hashParagraphBlock(
      emptyParagraph({ defaultFontSize: 11, defaultFontFamily: 'Inter' })
    );
    expect(a).toBe(b);
  });

  test('empty paragraph with no defaults differs from one with defaults', () => {
    const noDefaults = hashParagraphBlock(emptyParagraph({}));
    const withSize = hashParagraphBlock(emptyParagraph({ defaultFontSize: 48 }));
    expect(noDefaults).not.toBe(withSize);
  });
});

describe('hashParagraphBlock ignores paint-only revision state (T34)', () => {
  // The key must capture measured GEOMETRY only. Revision state (pilcrow glyph,
  // margin change bar, struck/colored runs) is read off `block.attrs` at paint
  // time, never off the cached Measure — so keying on it bought nothing and made
  // every marker toggle re-measure the paragraph. T27-04 had it the other way
  // round; T34 corrected it (see the measure-count test in
  // `measuring/__tests__/paragraph-mark-revision-measure-reuse.test.ts`).
  test('pPrIns / pPrDel keep the clean paragraph hash (marker toggle reuses the entry)', () => {
    const clean = hashParagraphBlock(emptyParagraph({}));
    const ins = hashParagraphBlock(
      emptyParagraph({ pPrIns: { revisionId: 42, author: 'Jane', date: null } })
    );
    const del = hashParagraphBlock(
      emptyParagraph({ pPrDel: { revisionId: 43, author: 'Jane', date: null } })
    );
    expect(ins).toBe(clean);
    expect(del).toBe(clean);
    // Different revision ids of the same kind share the entry too — the id only
    // reaches the DOM, never the geometry.
    const other = hashParagraphBlock(
      emptyParagraph({ pPrIns: { revisionId: 44, author: 'Jane', date: null } })
    );
    expect(other).toBe(ins);
  });

  test('property-change histories and run revision marks keep the clean hash', () => {
    const clean = hashParagraphBlock(emptyParagraph({}));
    expect(hashParagraphBlock(emptyParagraph({ pPrChange: [] }))).toBe(clean);
    expect(hashParagraphBlock(emptyParagraph({ paraRPrChange: [] }))).toBe(clean);
    expect(
      hashParagraphBlock(
        emptyParagraph({
          sectPrChange: {
            type: 'sectionPropertyChange',
            info: { id: 9, author: 'Jane' },
          },
        })
      )
    ).toBe(clean);
    expect(hashParagraphBlock(emptyParagraph({ hasRevisionChange: true }))).toBe(clean);
  });
});
