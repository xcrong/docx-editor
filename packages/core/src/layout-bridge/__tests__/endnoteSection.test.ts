/**
 * Endnote section pipeline (#89).
 *
 * The viewer parsed `word/endnotes.xml` but never consumed it: the layout
 * chain had no endnote branch, so note bodies never reached any page. These
 * tests pin the new branch — collect refs → build content → render items —
 * on a synthetic document (no binary fixture dependency).
 */
import { describe, expect, test } from 'bun:test';
import { toProseDoc } from '../../prosemirror/conversion/toProseDoc';
import { toFlowBlocks } from '../toFlowBlocks';
import {
  buildEndnoteContentMap,
  buildEndnoteRenderItems,
  buildFootnoteContentMap,
  collectEndnoteRefs,
  collectFootnoteRefs,
  resolveEndnoteNumberFormat,
} from '../footnoteLayout';
import type { FlowBlock, Measure, ParagraphBlock, TextRun } from '../../layout-engine/types';
import type { Document, Endnote, NumberFormat } from '../../types/document';

const ENDNOTE_BODY_TEXT = '生成说明：本示例文档一键生成';

function endnoteDoc(): Document {
  return {
    package: {
      document: {
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'run',
                content: [
                  { type: 'text', text: '详见尾注' },
                  { type: 'endnoteRef', id: 2 },
                ],
              },
            ],
          },
        ],
      },
      endnotes: [
        {
          type: 'endnote',
          id: 2,
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'run', content: [{ type: 'endnoteRefMark' }] },
                { type: 'run', content: [{ type: 'text', text: ENDNOTE_BODY_TEXT }] },
              ],
            },
          ],
        },
      ],
    },
  } as unknown as Document;
}

/** Stand-in measurer: 20px per paragraph, 0 for anything else. */
function stubMeasure(blocks: { kind: string }[]): Measure[] {
  return blocks.map((b) =>
    b.kind === 'paragraph'
      ? ({ kind: 'paragraph', totalHeight: 20, lines: [] } as unknown as Measure)
      : ({ kind: b.kind, totalHeight: 0 } as unknown as Measure)
  );
}

describe('endnote section pipeline (#89)', () => {
  test('body endnote refs are collected (footnote refs are not)', () => {
    const pmDoc = toProseDoc(endnoteDoc());
    const blocks = toFlowBlocks(pmDoc);
    const refs = collectEndnoteRefs(blocks);
    expect(refs.length).toBe(1);
    expect(refs[0].endnoteId).toBe(2);
    expect(collectFootnoteRefs(blocks)).toEqual([]);
  });

  test('content map + render items carry the note body in display order', () => {
    const doc = endnoteDoc();
    const pmDoc = toProseDoc(doc);
    const blocks = toFlowBlocks(pmDoc);
    const refs = collectEndnoteRefs(blocks);
    const contentMap = buildEndnoteContentMap(doc.package.endnotes as Endnote[], refs, 500, {
      measureBlocks: stubMeasure,
    });
    expect(contentMap.has(2)).toBe(true);
    const items = buildEndnoteRenderItems(refs, contentMap, doc);
    expect(items.length).toBe(1);
    // Endnotes default to lowerRoman (issue #171) — one note is "i".
    expect(items[0].displayNumber).toBe('i');
    expect(items[0].text).toContain(ENDNOTE_BODY_TEXT);
  });

  test('separators and dangling references are skipped', () => {
    const doc = endnoteDoc();
    const separators = [
      { type: 'endnote', id: 0, noteType: 'separator', content: [] },
      { type: 'endnote', id: 1, noteType: 'continuationSeparator', content: [] },
    ] as unknown as Endnote[];
    const refs = [{ endnoteId: 999 }];
    const contentMap = buildEndnoteContentMap(
      [...(doc.package.endnotes as Endnote[]), ...separators],
      refs,
      500,
      { measureBlocks: stubMeasure }
    );
    expect(contentMap.size).toBe(0);
    expect(buildEndnoteRenderItems(refs, contentMap, doc)).toEqual([]);
  });

  test('no endnotes part yields no render items', () => {
    const doc = endnoteDoc();
    doc.package.endnotes = undefined;
    expect(buildEndnoteRenderItems([{ endnoteId: 2 }], new Map(), doc)).toEqual([]);
  });
});

// ============================================================================
// Display numbering — w:endnotePr w:numFmt (issue #171)
// ============================================================================

/**
 * Document with `count` endnotes referenced in order, carrying an optional
 * `w:endnotePr` `w:numFmt` on the final section's properties.
 */
function numberedEndnoteDoc(numFmt?: NumberFormat, count = 3): Document {
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  return {
    package: {
      document: {
        content: [
          {
            type: 'paragraph',
            content: ids.map((id) => ({
              type: 'run',
              content: [{ type: 'endnoteRef', id }],
            })),
          },
        ],
        ...(numFmt
          ? { finalSectionProperties: { endnotePr: { numFmt } } }
          : { finalSectionProperties: {} }),
      },
      endnotes: ids.map((id) => ({
        type: 'endnote',
        id,
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'run', content: [{ type: 'endnoteRefMark' }] },
              { type: 'run', content: [{ type: 'text', text: `note ${id}` }] },
            ],
          },
        ],
      })),
    },
  } as unknown as Document;
}

/** Painted marker text of the first paragraph, per endnote id in order. */
function markersOf(contentMap: Map<number, { blocks: FlowBlock[] }>, ids: number[]): string[] {
  return ids.map((id) => {
    const first = contentMap.get(id)!.blocks[0] as ParagraphBlock;
    return ((first.runs[0] as TextRun).text ?? '').trim();
  });
}

function numberEndnoteDoc(doc: Document): {
  markers: string[];
  displayNumbers: string[];
  ids: number[];
} {
  const pmDoc = toProseDoc(doc);
  const blocks = toFlowBlocks(pmDoc);
  const refs = collectEndnoteRefs(blocks);
  const ids = refs.map((r) => r.endnoteId);
  const contentMap = buildEndnoteContentMap(doc.package.endnotes as Endnote[], refs, 500, {
    measureBlocks: stubMeasure,
    // The production caller (computeLayout) resolves the format from the
    // document's section properties — mirror that here.
    numberFormat: resolveEndnoteNumberFormat(doc),
  });
  const items = buildEndnoteRenderItems(refs, contentMap, doc);
  return {
    markers: markersOf(contentMap, ids),
    displayNumbers: items.map((i) => i.displayNumber),
    ids,
  };
}

describe('endnote display numbering (issue #171)', () => {
  test('missing w:endnotePr w:numFmt defaults to lowerRoman (i, ii, iii)', () => {
    const { markers, displayNumbers } = numberEndnoteDoc(numberedEndnoteDoc());
    expect(markers).toEqual(['i', 'ii', 'iii']);
    expect(displayNumbers).toEqual(['i', 'ii', 'iii']);
  });

  test('resolveEndnoteNumberFormat falls back to lowerRoman', () => {
    expect(resolveEndnoteNumberFormat(numberedEndnoteDoc())).toBe('lowerRoman');
    expect(resolveEndnoteNumberFormat(numberedEndnoteDoc('decimal'))).toBe('decimal');
    expect(resolveEndnoteNumberFormat(null)).toBe('lowerRoman');
  });

  test('explicit w:endnotePr w:numFmt="decimal" renders 1, 2, 3', () => {
    const { markers, displayNumbers } = numberEndnoteDoc(numberedEndnoteDoc('decimal'));
    expect(markers).toEqual(['1', '2', '3']);
    expect(displayNumbers).toEqual(['1', '2', '3']);
  });

  test('explicit lowerLetter renders a, b, c', () => {
    const { markers, displayNumbers } = numberEndnoteDoc(numberedEndnoteDoc('lowerLetter'));
    expect(markers).toEqual(['a', 'b', 'c']);
    expect(displayNumbers).toEqual(['a', 'b', 'c']);
  });

  test('explicit upperRoman renders I, II, III', () => {
    const { markers, displayNumbers } = numberEndnoteDoc(numberedEndnoteDoc('upperRoman'));
    expect(markers).toEqual(['I', 'II', 'III']);
    expect(displayNumbers).toEqual(['I', 'II', 'III']);
  });

  test('explicit upperLetter renders A, B, C', () => {
    const { markers } = numberEndnoteDoc(numberedEndnoteDoc('upperLetter'));
    expect(markers).toEqual(['A', 'B', 'C']);
  });

  test('footnote numbering stays decimal without a numFmt', () => {
    const ids = [1, 2, 3];
    const doc = {
      package: {
        document: {
          content: [
            {
              type: 'paragraph',
              content: ids.map((id) => ({
                type: 'run',
                content: [{ type: 'footnoteRef', id }],
              })),
            },
          ],
        },
        footnotes: ids.map((id) => ({
          type: 'footnote',
          id,
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'run', content: [{ type: 'footnoteRefMark' }] },
                { type: 'run', content: [{ type: 'text', text: `note ${id}` }] },
              ],
            },
          ],
        })),
      },
    } as unknown as Document;
    const blocks = toFlowBlocks(toProseDoc(doc));
    const refs = collectFootnoteRefs(blocks);
    const contentMap = buildFootnoteContentMap(doc.package.footnotes!, refs, 500, {
      measureBlocks: stubMeasure,
    });
    expect(
      markersOf(
        contentMap,
        refs.map((r) => r.footnoteId)
      )
    ).toEqual(['1', '2', '3']);
  });
});
