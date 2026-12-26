/**
 * T34 — a paragraph-mark revision toggle must not re-measure the paragraph.
 *
 * Suggesting-mode Backspace at a paragraph start stamps `pPrDel` on the previous
 * paragraph; accept/reject of `pPrIns`/`pPrDel`/move markers clears it. Those
 * markers are painted from `block.attrs` (pilcrow glyph + margin change bar) and
 * measurement ignores revision state entirely — so the old cache-key
 * discriminator (`pdel:<id>` …) only cost work: every toggle re-keyed to a fresh
 * entry and re-measured a paragraph whose geometry was already known.
 *
 * Asserted as a measure-count budget: the toggled pass must add zero
 * `measureParagraph` calls.
 */

import { beforeEach, describe, expect, test } from 'bun:test';
import type { Measure, ParagraphBlock } from '../../../layout-engine/types';
import {
  clearParagraphMeasureCache,
  getCachedParagraphMeasure,
  setCachedParagraphMeasure,
} from '../cache';
import { measureParagraph } from '../measureParagraph';

const WIDTH = 600;

/** Mirrors the adapters' caching measureBlock for the paragraph path. */
let measureCalls = 0;
function measureParagraphWithCache(block: ParagraphBlock): Measure {
  const cached = getCachedParagraphMeasure(block, WIDTH);
  if (cached) return cached;
  measureCalls += 1;
  const measure = measureParagraph(block, WIDTH);
  setCachedParagraphMeasure(block, WIDTH, measure);
  return measure;
}

/** Empty paragraphs (no DOM text measurement needed) with distinct geometry. */
function emptyParagraph(id: string, fontSize = 11, attrs: Partial<ParagraphBlock['attrs']> = {}) {
  const block: ParagraphBlock = {
    kind: 'paragraph',
    id,
    runs: [],
    pmStart: 0,
    pmEnd: 0,
    attrs: { defaultFontSize: fontSize, defaultFontFamily: 'Arial Narrow', ...attrs },
  };
  return block;
}

describe('paragraph-mark revision toggles reuse the cached measure (T34)', () => {
  beforeEach(() => {
    clearParagraphMeasureCache();
    measureCalls = 0;
  });

  test('stamping pPrDel on a paragraph costs no re-measure', () => {
    // 20 paragraphs, each with its own geometry → 20 cache entries. Paragraph #5
    // is the one suggesting-mode Backspace stamps `pPrDel` on.
    const before = Array.from({ length: 20 }, (_, i) => emptyParagraph(`b${i}`, 11 + i));
    for (const block of before) measureParagraphWithCache(block);
    expect(measureCalls).toBe(20);

    const after = before.map((block, i) =>
      i === 5
        ? emptyParagraph(`b${i}`, 11 + i, {
            pPrDel: { revisionId: 771, author: 'Jane', date: null },
          })
        : block
    );
    const pass = after.map((block) => measureParagraphWithCache(block));

    // The only block whose revision state changed still hits the cache…
    expect(measureCalls).toBe(20);
    // …and gets the very measurement the clean paragraph produced.
    const clean = getCachedParagraphMeasure(before[5], WIDTH) as Measure;
    expect(pass[5]).toBe(clean);

    // Reject (clear the marker) must not re-measure either — the cleared
    // paragraph keys to the entry both passes already share.
    for (const block of before) measureParagraphWithCache(block);
    expect(measureCalls).toBe(20);
  });

  test('pPrIns / move pairs / property-change histories likewise cost nothing', () => {
    const clean = emptyParagraph('p0');
    const baseline = measureParagraphWithCache(clean);
    expect(measureCalls).toBe(1);

    const variants: Array<Partial<ParagraphBlock['attrs']>> = [
      { pPrIns: { revisionId: 1, author: 'Jane', date: null } },
      { pPrDel: { revisionId: 2, author: 'Jane', date: null } },
      { pPrMoveFrom: { revisionId: 3, author: 'Jane', date: null } },
      { pPrMoveTo: { revisionId: 4, author: 'Jane', date: null } },
      { pPrChange: [{ type: 'paragraphPropertyChange', info: { id: 5, author: 'Jane' } }] },
      {
        paraRPrChange: [{ type: 'paragraphMarkPropertyChange', info: { id: 6, author: 'Jane' } }],
      },
      { hasRevisionChange: true },
    ];
    for (const attrs of variants) {
      expect(measureParagraphWithCache(emptyParagraph('p0', 11, attrs))).toBe(baseline);
    }
    expect(measureCalls).toBe(1);
  });
});
