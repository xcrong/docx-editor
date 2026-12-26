/**
 * Footnote Layout Utilities
 *
 * Footnote/endnote rendering pipeline plus page-mapping helpers:
 * - scanning FlowBlocks for footnote references and their PM positions
 * - mapping references to the page that ends up containing them
 * - converting a Footnote → FootnoteContent via the body pipeline
 *   (footnoteToProseDoc → toFlowBlocks → caller-supplied measureBlocks)
 * - reserving per-page footnote area heights for layout
 *
 * Everything that's pure OOXML / FlowBlock semantics lives here so the
 * React, Vue, and any future adapters can share the conversion logic
 * and just supply their own measurement function (which depends on
 * platform-specific Canvas/font metrics).
 */

import type {
  BlockId,
  FlowBlock,
  ParagraphBlock,
  Measure,
  Page,
  Layout,
  FootnoteContent,
  TextRun,
} from '../layout-engine/types';
import { layoutDocument, type LayoutOptions } from '../layout-engine';
import type {
  Document,
  Endnote,
  Footnote,
  NumberFormat,
  Style,
  StyleDefinitions,
  Theme,
} from '../types/document';
import type { FootnoteRenderItem } from '../layout-painter';
import { footnoteToProseDoc } from '../prosemirror/conversion/toProseDoc';
import { toFlowBlocks } from './toFlowBlocks';
import { getEndnoteText, getFootnoteText } from '../docx/footnoteParser';
import { formatNumber } from '../docx/numberingParser';

/** Separator line height + vertical padding in pixels. */
export const FOOTNOTE_SEPARATOR_HEIGHT = 12;

/**
 * Gutter between footnote columns when `w15:footnoteColumns` > 1, in pixels
 * (≈ 0.25in). Shared by the reserved-height/measurement path (core) and the
 * footnote painter so a footnote measured at column width paints into a column
 * of exactly that width. Single-column footnotes never consult it.
 */
export const FOOTNOTE_COLUMN_GAP_PX = 24;

/**
 * Hard cap on the multi-pass footnote layout loop. Reserving footnote
 * space can move a reference to another page, so adapters keep remapping
 * until the page→height contract is stable. Dense layouts converge in
 * 2–3 passes in practice; 6 is a safe ceiling.
 */
export const MAX_FOOTNOTE_LAYOUT_PASSES = 6;

/**
 * Compare two per-page footnote reservation maps. Used by the React +
 * Vue adapters to detect when the multi-pass loop has converged.
 */
export function footnoteReservedHeightsEqual(
  a: Map<number, number>,
  b: Map<number, number>
): boolean {
  if (a.size !== b.size) return false;
  for (const [pageNumber, height] of a) {
    if (b.get(pageNumber) !== height) return false;
  }
  return true;
}

function footnoteReservedHeightsCover(
  reserved: Map<number, number>,
  required: Map<number, number>
): boolean {
  for (const [pageNumber, height] of required) {
    if ((reserved.get(pageNumber) ?? 0) < height) return false;
  }
  return true;
}

function mergeFootnoteReservedHeights(
  a: Map<number, number>,
  b: Map<number, number>
): Map<number, number> {
  const merged = new Map(a);
  for (const [pageNumber, height] of b) {
    merged.set(pageNumber, Math.max(merged.get(pageNumber) ?? 0, height));
  }
  return merged;
}

/**
 * Fallback footnote font size in points. Word's built-in "Footnote Text"
 * style sets 8pt; we apply the resolved "FootnoteText" / "footnote text"
 * style size when styles are available (see {@link resolveFootnoteFontSizePt})
 * and fall back to this only when the style is absent or sets no size
 * (avoids overriding authored sizes either way — this only fills runs with
 * no explicit `fontSize`).
 */
const FOOTNOTE_FONT_SIZE_PT = 8;

/**
 * Style identities consulted by {@link resolveNoteFontSizePt}, in priority
 * order. Word authors the built-in note styles with these ids/names
 * (`<w:style w:styleId="FootnoteText"><w:name w:val="footnote text"/>`);
 * matching both covers renamed/localized documents where either half
 * survived (e.g. the footnote-roundtrip fixture's `EndnoteText`→`FootnoteText`
 * style, or a styleId preserved without its display name).
 */
const FOOTNOTE_STYLE_IDS = ['FootnoteText'];
const FOOTNOTE_STYLE_NAMES = ['footnote text'];
const ENDNOTE_STYLE_IDS = ['EndnoteText', 'FootnoteText'];
const ENDNOTE_STYLE_NAMES = ['endnote text', 'footnote text'];

/**
 * Resolve the default note font size (points) from parsed style definitions.
 *
 * Looks up the first style matching `styleIds` (exact `styleId`) or
 * `styleNames` (case-insensitive `name`), then reads its run size
 * (`rPr.fontSize`, half-points → points; `fontSizeCs` and
 * `pPr.runProperties` as fallbacks). `StyleDefinitions.styles` entries are
 * already `basedOn`-resolved by `parseStyles`, so inheritance is included.
 *
 * Returns `FOOTNOTE_FONT_SIZE_PT` when styles are absent, no style matches,
 * or the matched style sets no usable size — the note pipeline must never
 * fail to lay out for lack of a style size.
 */
function resolveNoteFontSizePt(
  styles: StyleDefinitions | null | undefined,
  styleIds: string[],
  styleNames: string[]
): number {
  const defs = styles?.styles;
  if (!defs) return FOOTNOTE_FONT_SIZE_PT;
  // Exact styleId hits win over display-name hits, and earlier ids win over
  // later ones (so endnotes prefer EndnoteText over the FootnoteText
  // fallback regardless of document order).
  for (const wantedId of styleIds) {
    for (const style of defs) {
      if (style.styleId === wantedId) {
        const pt = noteStyleSizeToPt(style);
        if (pt != null) return pt;
        break;
      }
    }
  }
  for (const wantedName of styleNames) {
    for (const style of defs) {
      if (style.name != null && style.name.trim().toLowerCase() === wantedName) {
        const pt = noteStyleSizeToPt(style);
        if (pt != null) return pt;
        break;
      }
    }
  }
  return FOOTNOTE_FONT_SIZE_PT;
}

/**
 * Read a note style's run size in points. Returns `undefined` when the
 * style sets no usable size so the caller can keep looking / fall back.
 */
function noteStyleSizeToPt(style: Style): number | undefined {
  const halfPoints =
    style.rPr?.fontSize ?? style.rPr?.fontSizeCs ?? style.pPr?.runProperties?.fontSize;
  if (halfPoints == null || !Number.isFinite(halfPoints) || halfPoints <= 0) return undefined;
  const pt = halfPoints / 2;
  // Guard against corrupt styles.xml: w:sz is half-points, so a resolved
  // size above 100pt means the value is garbage (unit confusion, truncated
  // XML, hostile file) rather than an intentional style. Reject it and let
  // the caller fall back to the 8pt built-in instead of blowing up the note
  // layout with a giant run.
  if (!Number.isFinite(pt) || pt <= 0 || pt > 100) return undefined;
  return pt;
}

/**
 * Resolve the footnote default font size (points) from `styles.xml`.
 * Falls back to {@link FOOTNOTE_FONT_SIZE_PT} (Word's 8pt built-in) when
 * the "FootnoteText" / "footnote text" style is absent or sets no size.
 *
 * Module-private: the only caller is {@link applyFootnotePresentation} in
 * this file. Adapter authors and tests should go through that function
 * (or `convertFootnoteToContent`) rather than resolving sizes directly,
 * so the default-size policy stays in one place.
 */
function resolveFootnoteFontSizePt(styles?: StyleDefinitions | null): number {
  return resolveNoteFontSizePt(styles, FOOTNOTE_STYLE_IDS, FOOTNOTE_STYLE_NAMES);
}

/**
 * Resolve the endnote default font size (points) from `styles.xml`.
 * Prefers "EndnoteText" / "endnote text", accepts "FootnoteText" as a
 * fallback (some documents reuse the footnote style for endnotes), else
 * falls back to {@link FOOTNOTE_FONT_SIZE_PT}.
 *
 * Module-private, same rationale as {@link resolveFootnoteFontSizePt}.
 */
function resolveEndnoteFontSizePt(styles?: StyleDefinitions | null): number {
  return resolveNoteFontSizePt(styles, ENDNOTE_STYLE_IDS, ENDNOTE_STYLE_NAMES);
}

/**
 * OOXML default number format for endnote display numbers: ECMA-376 §17.11.3
 * `w:endnotePr` defaults `w:numFmt` to `lowerRoman` (footnotes default to
 * `decimal`, §17.11.20 — the two must not be conflated).
 */
export const ENDNOTE_DEFAULT_NUMBER_FORMAT: NumberFormat = 'lowerRoman';

/**
 * Number-format default per note kind — the fallback when the document has
 * no explicit `w:FootnotePr`/`w:EndnotePr` `w:numFmt`.
 */
function defaultNumberFormatFor(noteKind: 'footnote' | 'endnote'): NumberFormat {
  return noteKind === 'endnote' ? ENDNOTE_DEFAULT_NUMBER_FORMAT : 'decimal';
}

/**
 * Resolve the endnote display-number format from the document's section
 * properties (`w:endnotePr w:numFmt`), defaulting to
 * {@link ENDNOTE_DEFAULT_NUMBER_FORMAT}. `finalSectionProperties` is the
 * section the document-end endnote sheet belongs to; an earlier section's
 * `w:endnotePr` is the fallback when the final `w:sectPr` carries none
 * (Word requires the value to be identical doc-wide anyway).
 *
 * Lives in core so the content conversion and the render-item payload read
 * the format through one policy.
 */
export function resolveEndnoteNumberFormat(doc: Document | null | undefined): NumberFormat {
  const body = doc?.package?.document;
  return (
    body?.finalSectionProperties?.endnotePr?.numFmt ??
    body?.sections?.find((s) => s.properties?.endnotePr?.numFmt)?.properties?.endnotePr?.numFmt ??
    ENDNOTE_DEFAULT_NUMBER_FORMAT
  );
}

/**
 * Where an endnote reference lives, as found by {@link collectEndnoteRefs}.
 *
 * Same shape as {@link FootnoteRefLocation} (table context included) but
 * keyed by endnote id. Endnotes render in a document-end section rather
 * than per-page footnote areas, so no page mapping consumes the table
 * context today — it is recorded anyway so a future per-section (`sectEnd`)
 * layout can reuse it without rescanning.
 */
export type EndnoteRefLocation = {
  endnoteId: number;
  pmPos: number;
  /** Id of the outermost enclosing table block, when the ref is in a table cell. */
  tableBlockId?: BlockId;
  /** Index (into the outermost table's `rows`) of the row holding the ref. */
  rowIndex?: number;
};

type NoteRefKind = 'footnote' | 'endnote';

/**
 * Shared FlowBlock walker behind {@link collectFootnoteRefs} and
 * {@link collectEndnoteRefs}. `kind` selects which run marker
 * (`footnoteRefId` vs `endnoteRefId`) is collected; the id is stored
 * under a neutral `noteId` key and renamed by the wrappers.
 */
function collectNoteRefs(
  blocks: FlowBlock[],
  kind: NoteRefKind
): Array<{ noteId: number; pmPos: number; tableBlockId?: BlockId; rowIndex?: number }> {
  const refs: Array<{
    noteId: number;
    pmPos: number;
    tableBlockId?: BlockId;
    rowIndex?: number;
  }> = [];

  const walk = (
    input: FlowBlock[],
    tableCtx?: { tableBlockId: BlockId; rowIndex: number }
  ): void => {
    for (const block of input) {
      if (block.kind === 'paragraph') {
        for (const run of block.runs) {
          if (run.kind !== 'text') continue;
          const noteId = kind === 'footnote' ? run.footnoteRefId : run.endnoteRefId;
          if (noteId != null) {
            refs.push({
              noteId,
              pmPos: run.pmStart ?? 0,
              ...(tableCtx ?? {}),
            });
          }
        }
      } else if (block.kind === 'table') {
        block.rows.forEach((row, rowIndex) => {
          for (const cell of row.cells) {
            // Keep the outermost table context for nested tables: the outer
            // row is the unit the paginator places on a page.
            walk(cell.blocks, tableCtx ?? { tableBlockId: block.id, rowIndex });
          }
        });
      } else if (block.kind === 'textBox') {
        walk(block.content, tableCtx);
      }
    }
  };

  walk(blocks);

  return refs;
}

/**
 * Where a footnote reference lives, as found by {@link collectFootnoteRefs}.
 *
 * `pmPos` alone is enough to attribute a reference to a page for ordinary
 * (paragraph) content, whose fragments carry a per-page pm sub-range. A table
 * is different: it splits across pages by ROW, but every `TableFragment` keeps
 * the whole table's `pmStart`/`pmEnd` (those drive selection mapping and must
 * not be narrowed). So for a reference authored inside a table cell we also
 * record the OUTERMOST table's id and the index of the row that contains it,
 * letting {@link mapFootnotesToPages} attribute the reference to the page that
 * actually laid out that row.
 */
export type FootnoteRefLocation = {
  footnoteId: number;
  pmPos: number;
  /** Id of the outermost enclosing table block, when the ref is in a table cell. */
  tableBlockId?: BlockId;
  /** Index (into the outermost table's `rows`) of the row holding the ref. */
  rowIndex?: number;
};

// ============================================================================
// 1. Scan FlowBlocks for footnote / endnote references
// ============================================================================

/**
 * Scan FlowBlocks for runs with footnoteRefId set.
 * Returns a list of {@link FootnoteRefLocation} in document order.
 *
 * Recurses into container blocks (table cells, text boxes) so footnote
 * references authored anywhere in the body reach the page-reservation
 * pass. Without this, a `footnoteRefId` nested inside a table cell never
 * gets mapped to a page and the per-page `.layout-footnote-area` silently
 * drops that entry even though the body still renders the in-line ref
 * marker.
 *
 * For refs inside a table, the OUTERMOST table's id and row index are
 * recorded (a nested table keeps the outer context, since the outer row is
 * what the paginator splits into per-page fragments).
 */
export function collectFootnoteRefs(blocks: FlowBlock[]): FootnoteRefLocation[] {
  return collectNoteRefs(blocks, 'footnote').map((r) => ({
    footnoteId: r.noteId,
    pmPos: r.pmPos,
    ...(r.tableBlockId != null && r.rowIndex != null
      ? { tableBlockId: r.tableBlockId, rowIndex: r.rowIndex }
      : {}),
  }));
}

/**
 * Scan FlowBlocks for runs with endnoteRefId set.
 * Returns a list of {@link EndnoteRefLocation} in document order.
 *
 * This is the endnote half of the pipeline the viewer was missing (#89):
 * `toProseDoc`/`toFlowBlocks` already stamp `endnoteRefId` on reference
 * runs (so the in-line superscript markers paint), but nothing collected
 * them — so the note bodies in `word/endnotes.xml` never reached layout.
 * Shares the table/textBox recursion with {@link collectFootnoteRefs} via
 * the private walker above.
 */
export function collectEndnoteRefs(blocks: FlowBlock[]): EndnoteRefLocation[] {
  return collectNoteRefs(blocks, 'endnote').map((r) => ({
    endnoteId: r.noteId,
    pmPos: r.pmPos,
    ...(r.tableBlockId != null && r.rowIndex != null
      ? { tableBlockId: r.tableBlockId, rowIndex: r.rowIndex }
      : {}),
  }));
}

// ============================================================================
// 2. Map footnote references to pages
// ============================================================================

/**
 * After layout, determine which footnotes appear on which pages.
 * Checks each page's fragments to see if any footnoteRef PM positions fall within.
 *
 * Returns Map<pageNumber, footnoteId[]> in document order.
 */
export function mapFootnotesToPages(
  pages: Page[],
  footnoteRefs: FootnoteRefLocation[]
): Map<number, number[]> {
  const pageFootnotes = new Map<number, number[]>();

  if (footnoteRefs.length === 0) return pageFootnotes;

  const assign = (pageNumber: number, footnoteId: number): void => {
    const existing = pageFootnotes.get(pageNumber) ?? [];
    // Avoid duplicates (same footnote shouldn't appear twice on same page)
    if (!existing.includes(footnoteId)) existing.push(footnoteId);
    pageFootnotes.set(pageNumber, existing);
  };

  // For each footnote ref, find which page it lands on.
  for (const ref of footnoteRefs) {
    let found = false;
    for (const page of pages) {
      for (const fragment of page.fragments) {
        let match = false;
        if (ref.tableBlockId != null && ref.rowIndex != null) {
          // In-table ref: a table splits across pages by row, but every
          // fragment keeps the whole table's pm range, so a pm-position match
          // would land every ref on the first table page. Attribute the ref to
          // the fragment whose [fromRow, toRow) slice contains its row.
          match =
            fragment.kind === 'table' &&
            fragment.blockId === ref.tableBlockId &&
            ref.rowIndex >= fragment.fromRow &&
            ref.rowIndex < fragment.toRow;
        } else {
          const pmStart = fragment.pmStart ?? -1;
          const pmEnd = fragment.pmEnd ?? -1;
          match = pmStart >= 0 && pmEnd >= 0 && ref.pmPos >= pmStart && ref.pmPos < pmEnd;
        }
        if (match) {
          assign(page.number, ref.footnoteId);
          found = true;
          break;
        }
      }
      if (found) break;
    }
  }

  return pageFootnotes;
}

// ============================================================================
// 3. Convert a footnote to renderable FlowBlocks (body-pipeline)
// ============================================================================

/**
 * Footnote-specific block normalization. Mirrors the spirit of
 * `normalizeHeaderFooterMeasureBlocks`: post-process the body-pipeline
 * output for a single footnote so it carries the correct visual prefix
 * (its display number, rendered as a superscript) and a default font
 * size for any run that didn't specify one.
 *
 * The default size is resolved from the "FootnoteText" / "footnote text"
 * paragraph style (or "EndnoteText" / "endnote text" when `noteKind` is
 * `'endnote'`), falling back to Word's 8pt built-in when the style is
 * absent or sets no size. Runs that already carry an explicit `fontSize`
 * (authored direct formatting or a style-resolved size from the
 * `footnoteToProseDoc → toFlowBlocks` cascade) are left untouched.
 *
 * The displayNumber is prepended onto the FIRST paragraph as a fresh
 * superscript text run — visually matches Word's footnote numbering
 * without disturbing the authored runs.
 *
 * Exported for callers that want to compose their own conversion
 * pipeline; `convertFootnoteToContent` calls it as part of its flow.
 */
export function applyFootnotePresentation(
  blocks: FlowBlock[],
  displayNumber: number,
  styles?: StyleDefinitions | null,
  noteKind: 'footnote' | 'endnote' = 'footnote',
  numberFormat: NumberFormat = 'decimal'
): FlowBlock[] {
  const defaultFontSizePt =
    noteKind === 'endnote' ? resolveEndnoteFontSizePt(styles) : resolveFootnoteFontSizePt(styles);
  const markerText = `${formatNumber(displayNumber, numberFormat)}  `;
  if (blocks.length === 0) {
    return [
      {
        kind: 'paragraph',
        id: `fn-empty-${displayNumber}`,
        runs: [
          {
            kind: 'text',
            text: markerText,
            fontSize: defaultFontSizePt,
            superscript: true,
          },
        ],
      } as ParagraphBlock,
    ];
  }

  // Apply the resolved default size to every run that didn't specify a
  // fontSize. Mutating a copy keeps the input blocks pure for caching upstream.
  const out = blocks.map((b) => {
    if (b.kind !== 'paragraph') return b;
    const para = b as ParagraphBlock;
    return {
      ...para,
      runs: para.runs.map((r) => {
        if (r.kind === 'text' || r.kind === 'tab') {
          if (r.fontSize == null) {
            return { ...r, fontSize: defaultFontSizePt };
          }
        }
        return r;
      }),
    } as ParagraphBlock;
  });

  // Prepend display number on the first paragraph.
  const first = out[0];
  if (first.kind === 'paragraph') {
    const firstPara = first as ParagraphBlock;
    // Match the marker's font to the note text it precedes. Word renders the
    // footnote number in the FootnoteText paragraph font; the FootnoteReference
    // char style only adds superscript, not a face. Without this the synthetic
    // run carries no fontFamily and the painter falls back to the inherited
    // container default, so the number renders in a different font than the
    // note text. When the note text itself has no explicit font we leave the
    // marker unset too (both then inherit the same container font and match).
    const firstTextRun = firstPara.runs.find((r) => r.kind === 'text') as TextRun | undefined;
    const numberRun: TextRun = {
      kind: 'text',
      text: markerText,
      fontSize: defaultFontSizePt,
      superscript: true,
      ...(firstTextRun?.fontFamily ? { fontFamily: firstTextRun.fontFamily } : {}),
    };
    out[0] = {
      ...firstPara,
      runs: [numberRun, ...firstPara.runs],
    } as ParagraphBlock;
  }

  return out;
}

/**
 * Adapter-supplied block measurement function. The caller (React /
 * Vue / etc.) supplies its platform's measure routine — at minimum
 * paragraph + table + image + textBox — so this core helper stays
 * Canvas-free.
 */
export type MeasureBlocksFn = (blocks: FlowBlock[], contentWidth: number) => Measure[];

/**
 * Options for {@link convertFootnoteToContent}.
 */
export type ConvertFootnoteOptions = {
  /** The document's parsed style definitions, threaded into the body pipeline. */
  styles?: StyleDefinitions | null;
  /** Theme for resolving themed fills / fonts inside the footnote. */
  theme?: Theme | null;
  /** Measure callback supplied by the rendering adapter. */
  measureBlocks: MeasureBlocksFn;
  /**
   * Doc-level `w:defaultTabStop` (twips) from the body so list markers
   * inside footnotes honor the same tab grid.
   */
  defaultTabStopTwips?: number | null;
  /**
   * Which note style supplies the default font size when runs carry no
   * explicit size: `'footnote'` resolves "FootnoteText" / "footnote text",
   * `'endnote'` prefers "EndnoteText" / "endnote text". Defaults to
   * `'footnote'`; `convertEndnoteToContent` passes `'endnote'`.
   */
  noteKind?: 'footnote' | 'endnote';
  /**
   * Number format for the synthetic display-number marker prepended to the
   * note body — the section's `w:footnotePr` / `w:endnotePr` `w:numFmt`.
   * Unset means the note-kind default: decimal for footnotes,
   * {@link ENDNOTE_DEFAULT_NUMBER_FORMAT} for endnotes.
   */
  numberFormat?: NumberFormat;
};

/**
 * Convert a Footnote to renderable FootnoteContent via the body pipeline:
 * `footnoteToProseDoc → toFlowBlocks → applyFootnotePresentation →
 * measureBlocks`. Pre-PR (#378) this lived in a hand-rolled shadow stack
 * that silently dropped non-paragraph content; routing through the body
 * pipeline gives footnotes full block-kind support — paragraph + table
 * + image + textBox + fields.
 */
export function convertFootnoteToContent(
  footnote: Footnote,
  displayNumber: number,
  contentWidth: number,
  options: ConvertFootnoteOptions
): FootnoteContent {
  const pmDoc = footnoteToProseDoc(footnote.content, {
    styles: options.styles ?? undefined,
    theme: options.theme ?? null,
    defaultTabStopTwips: options.defaultTabStopTwips ?? null,
  });
  const rawBlocks = toFlowBlocks(pmDoc, { theme: options.theme ?? undefined });
  const noteKind = options.noteKind ?? 'footnote';
  const blocks = applyFootnotePresentation(
    rawBlocks,
    displayNumber,
    options.styles ?? null,
    noteKind,
    options.numberFormat ?? defaultNumberFormatFor(noteKind)
  );

  const measures = options.measureBlocks(blocks, contentWidth);

  const totalHeight = measures.reduce((h, m) => {
    if (m.kind === 'paragraph') return h + m.totalHeight;
    if (m.kind === 'table') return h + m.totalHeight;
    if (m.kind === 'image') return h + m.height;
    if (m.kind === 'textBox') return h + m.height;
    return h;
  }, 0);

  return {
    id: footnote.id,
    displayNumber,
    blocks,
    measures,
    height: totalHeight,
  };
}

/**
 * Build footnote content for all footnotes referenced in the document.
 * Display numbers are assigned by first-appearance order (the same way
 * Word renders them).
 */
export function buildFootnoteContentMap(
  footnotes: Footnote[],
  footnoteRefs: Array<{ footnoteId: number }>,
  contentWidth: number,
  options: ConvertFootnoteOptions
): Map<number, FootnoteContent> {
  const contentMap = new Map<number, FootnoteContent>();
  const footnoteById = new Map<number, Footnote>();

  for (const fn of footnotes) {
    if (fn.noteType === 'normal' || fn.noteType == null) {
      footnoteById.set(fn.id, fn);
    }
  }

  let displayNumber = 1;
  const seen = new Set<number>();

  for (const ref of footnoteRefs) {
    if (seen.has(ref.footnoteId)) continue;
    seen.add(ref.footnoteId);

    const footnote = footnoteById.get(ref.footnoteId);
    if (!footnote) continue;

    contentMap.set(
      ref.footnoteId,
      convertFootnoteToContent(footnote, displayNumber, contentWidth, options)
    );
    displayNumber++;
  }

  return contentMap;
}

// ============================================================================
// 3b. Endnote content for the document-end section (#89)
// ============================================================================

/**
 * Convert an Endnote to renderable FootnoteContent via the body pipeline.
 *
 * `Endnote.content` carries the same `BlockContent[]` model as
 * `Footnote.content` (paragraph + table + image + textBox per ECMA-376
 * §17.11.4), so this reuses {@link convertFootnoteToContent} directly —
 * the `as unknown as Footnote` cast only bridges the nominal `type`
 * discriminant (`'endnote'` vs `'footnote'`), which the pipeline never
 * reads. Display numbers are assigned by first-appearance order and rendered
 * per the section's `w:endnotePr w:numFmt` (defaults to `lowerRoman` per
 * ECMA-376 §17.11.3) — pass it via `options.numberFormat`, or read it from
 * the document with {@link resolveEndnoteNumberFormat}.
 */
export function convertEndnoteToContent(
  endnote: Endnote,
  displayNumber: number,
  contentWidth: number,
  options: ConvertFootnoteOptions
): FootnoteContent {
  return convertFootnoteToContent(endnote as unknown as Footnote, displayNumber, contentWidth, {
    ...options,
    noteKind: options.noteKind ?? 'endnote',
  });
}

/**
 * Build endnote content for all endnotes referenced in the document.
 * Display numbers are assigned by first-appearance order, mirroring
 * {@link buildFootnoteContentMap}. Separators and dangling references
 * (no matching `w:endnote` part) are skipped.
 */
export function buildEndnoteContentMap(
  endnotes: Endnote[],
  endnoteRefs: Array<{ endnoteId: number }>,
  contentWidth: number,
  options: ConvertFootnoteOptions
): Map<number, FootnoteContent> {
  const contentMap = new Map<number, FootnoteContent>();
  const endnoteById = new Map<number, Endnote>();

  for (const en of endnotes) {
    if (en.noteType === 'normal' || en.noteType == null) {
      endnoteById.set(en.id, en);
    }
  }

  let displayNumber = 1;
  const seen = new Set<number>();

  for (const ref of endnoteRefs) {
    if (seen.has(ref.endnoteId)) continue;
    seen.add(ref.endnoteId);

    const endnote = endnoteById.get(ref.endnoteId);
    if (!endnote) continue;

    contentMap.set(
      ref.endnoteId,
      convertEndnoteToContent(endnote, displayNumber, contentWidth, options)
    );
    displayNumber++;
  }

  return contentMap;
}

/**
 * Turn the endnote content map into the ordered render payload for the
 * document-end section (first-appearance order). Mirrors
 * {@link buildFootnoteRenderItems} but returns a flat list — endnotes
 * belong to the document end (`docEnd`, the default), not to any page.
 *
 * `displayNumber` carries the note's number in the section's
 * `w:endnotePr w:numFmt` (default `lowerRoman`), matching the marker the
 * content blocks were painted with.
 *
 * Lives in core so React + Vue both call the same helper.
 */
export function buildEndnoteRenderItems(
  endnoteRefs: Array<{ endnoteId: number }>,
  endnoteContentMap: Map<number, FootnoteContent>,
  doc: Document | null
): FootnoteRenderItem[] {
  const result: FootnoteRenderItem[] = [];
  if (!doc?.package?.endnotes) return result;

  const enLookup = new Map<number, Endnote>();
  for (const en of doc.package.endnotes) {
    if (en.noteType && en.noteType !== 'normal') continue;
    enLookup.set(en.id, en);
  }

  const seen = new Set<number>();
  const numberFormat = resolveEndnoteNumberFormat(doc);
  for (const ref of endnoteRefs) {
    if (seen.has(ref.endnoteId)) continue;
    seen.add(ref.endnoteId);
    const en = enLookup.get(ref.endnoteId);
    if (!en) continue;
    const content = endnoteContentMap.get(ref.endnoteId);
    const displayNum = content?.displayNumber ?? 0;
    result.push({
      displayNumber: formatNumber(displayNum, numberFormat),
      text: getEndnoteText(en),
      content,
    });
  }

  return result;
}

// ============================================================================
// 4. Per-page footnote area height reservation
// ============================================================================

/**
 * Distribute footnote items across `columns` balanced columns, preserving
 * document order (footnotes must still read in numeric sequence). Items fill
 * the first column until it reaches the balanced target height (≈ total / N),
 * then spill into the next column — the same order-preserving balance Word
 * applies to its footnote columns, not a greedy shortest-column packing
 * (which would scramble the reading order).
 *
 * `columns <= 1` (the default for ordinary single-column footnotes) returns a
 * single column unchanged, so callers that never opt into multi-column
 * footnotes are byte-for-byte unaffected.
 *
 * Pure and shared by the reserved-height calculation (core) and the footnote
 * painter (layout-painter) so the reserved area and the rendered columns are
 * computed from the same partition.
 */
export function distributeFootnotesIntoColumns<T extends { height: number }>(
  items: T[],
  columns: number
): T[][] {
  const n = Math.max(1, Math.floor(columns));
  if (n <= 1 || items.length <= 1) return [items];

  const total = items.reduce((sum, item) => sum + item.height, 0);
  const target = total / n;

  const result: T[][] = [[]];
  let columnHeight = 0;
  for (const item of items) {
    // Move to the next column once the current one has passed the balanced
    // target (measured at the item's midpoint to avoid lopsided splits) and
    // columns remain. Never leave a column empty.
    if (result.length < n && columnHeight > 0 && columnHeight + item.height / 2 > target) {
      result.push([]);
      columnHeight = 0;
    }
    result[result.length - 1].push(item);
    columnHeight += item.height;
  }

  return result;
}

/**
 * Calculate per-page footnote reserved heights.
 * Returns Map<pageNumber, reservedHeight>.
 *
 * With `columns > 1` the footnotes are balanced across that many columns and
 * the reserved height is the tallest column (plus the separator), since the
 * columns sit side by side — not the sum of every footnote height.
 */
export function calculateFootnoteReservedHeights(
  pageFootnoteMap: Map<number, number[]>,
  footnoteContentMap: Map<number, { height: number }>,
  columns: number = 1
): Map<number, number> {
  const reserved = new Map<number, number>();

  for (const [pageNumber, footnoteIds] of pageFootnoteMap) {
    const heights = footnoteIds
      .map((fnId) => footnoteContentMap.get(fnId)?.height ?? 0)
      .filter((h) => h > 0)
      .map((height) => ({ height }));

    if (heights.length === 0) continue;

    const cols = distributeFootnotesIntoColumns(heights, columns);
    const tallestColumn = cols.reduce(
      (max, col) =>
        Math.max(
          max,
          col.reduce((sum, item) => sum + item.height, 0)
        ),
      0
    );

    if (tallestColumn > 0) {
      // Add separator height
      reserved.set(pageNumber, tallestColumn + FOOTNOTE_SEPARATOR_HEIGHT);
    }
  }

  return reserved;
}

// ============================================================================
// 4b. Multi-pass footnote layout convergence
// ============================================================================

export interface StabilizeFootnoteLayoutArgs {
  blocks: FlowBlock[];
  measures: Measure[];
  layoutOpts: LayoutOptions;
  footnoteRefs: FootnoteRefLocation[];
  footnoteContentMap: Map<number, FootnoteContent>;
  /** First-pass layout already computed by the caller without reserved heights. */
  initialLayout: Layout;
  /**
   * Number of columns the footnote area is laid out in (`w15:footnoteColumns`).
   * Defaults to 1. When > 1, reserved heights are balanced across the columns
   * (tallest column wins) instead of summing every footnote, and the value is
   * written onto each footnote-bearing page as `page.footnoteColumns`.
   */
  footnoteColumns?: number;
}

export interface StabilizeFootnoteLayoutResult {
  layout: Layout;
  pageFootnoteMap: Map<number, number[]>;
  /** True if the loop converged before hitting MAX_FOOTNOTE_LAYOUT_PASSES. */
  converged: boolean;
}

/**
 * Run the multi-pass footnote layout loop. Reserving footnote space on a
 * page can move a reference to another page, which changes the reservation,
 * which can move references again. Iterate until the page→height contract
 * is the same one used by the latest layout, or `MAX_FOOTNOTE_LAYOUT_PASSES`
 * passes have run.
 *
 * Lives in core so the React + Vue adapters call the same loop and stay in
 * lockstep on convergence behaviour. Writes `page.footnoteIds` onto each
 * page in the returned layout so renderers can paint footnote areas.
 */
export function stabilizeFootnoteLayout(
  args: StabilizeFootnoteLayoutArgs
): StabilizeFootnoteLayoutResult {
  const { blocks, measures, layoutOpts, footnoteRefs, footnoteContentMap, initialLayout } = args;
  const footnoteColumns = Math.max(1, args.footnoteColumns ?? 1);

  let pageFootnoteMap = mapFootnotesToPages(initialLayout.pages, footnoteRefs);
  let footnoteReservedHeights = calculateFootnoteReservedHeights(
    pageFootnoteMap,
    footnoteContentMap,
    footnoteColumns
  );

  if (footnoteReservedHeights.size === 0) {
    return { layout: initialLayout, pageFootnoteMap, converged: true };
  }

  let newLayout = initialLayout;
  let converged = false;
  for (let pass = 0; pass < MAX_FOOTNOTE_LAYOUT_PASSES; pass++) {
    newLayout = layoutDocument(blocks, measures, {
      ...layoutOpts,
      footnoteReservedHeights,
    });

    const nextPageFootnoteMap = mapFootnotesToPages(newLayout.pages, footnoteRefs);
    const nextFootnoteReservedHeights = calculateFootnoteReservedHeights(
      nextPageFootnoteMap,
      footnoteContentMap,
      footnoteColumns
    );

    pageFootnoteMap = nextPageFootnoteMap;
    if (footnoteReservedHeightsEqual(footnoteReservedHeights, nextFootnoteReservedHeights)) {
      footnoteReservedHeights = nextFootnoteReservedHeights;
      converged = true;
      break;
    }
    footnoteReservedHeights = nextFootnoteReservedHeights;
  }

  if (!converged) {
    let fallbackReservedHeights = footnoteReservedHeights;
    let fallbackCovered = false;
    for (let pass = 0; pass < MAX_FOOTNOTE_LAYOUT_PASSES; pass++) {
      newLayout = layoutDocument(blocks, measures, {
        ...layoutOpts,
        footnoteReservedHeights: fallbackReservedHeights,
      });
      pageFootnoteMap = mapFootnotesToPages(newLayout.pages, footnoteRefs);
      const requiredHeights = calculateFootnoteReservedHeights(
        pageFootnoteMap,
        footnoteContentMap,
        footnoteColumns
      );
      if (footnoteReservedHeightsCover(fallbackReservedHeights, requiredHeights)) {
        fallbackCovered = true;
        break;
      }
      fallbackReservedHeights = mergeFootnoteReservedHeights(
        fallbackReservedHeights,
        requiredHeights
      );
    }
    if (!fallbackCovered) {
      newLayout = layoutDocument(blocks, measures, {
        ...layoutOpts,
        footnoteReservedHeights: fallbackReservedHeights,
      });
      pageFootnoteMap = mapFootnotesToPages(newLayout.pages, footnoteRefs);
    }
    console.warn(
      `[docx-editor] footnote layout did not stabilize within ${MAX_FOOTNOTE_LAYOUT_PASSES} passes; ` +
        'settling with conservative page reservations. If footnotes appear misplaced, please file a bug with the document.'
    );
  }

  for (const [pageNum, fnIds] of pageFootnoteMap) {
    const page = newLayout.pages.find((p) => p.number === pageNum);
    if (page) {
      page.footnoteIds = fnIds;
      if (footnoteColumns > 1) page.footnoteColumns = footnoteColumns;
    }
  }

  return { layout: newLayout, pageFootnoteMap, converged };
}

// ============================================================================
// 5. Build per-page render items
// ============================================================================

/**
 * Turn the page→footnote-id map into the per-page render payload that
 * `renderPages` consumes via `footnotesByPage`. Skips non-`normal` notes
 * (separators, continuation notices), reads the display number out of the
 * content map, and pulls plain text via `getFootnoteText`.
 *
 * Lives in core (not in either adapter) so React + Vue both call the
 * same helper — same rule as the rest of this module.
 */
export function buildFootnoteRenderItems(
  pageFootnoteMap: Map<number, number[]>,
  footnoteContentMap: Map<number, FootnoteContent>,
  doc: Document | null
): Map<number, FootnoteRenderItem[]> {
  const result = new Map<number, FootnoteRenderItem[]>();
  if (!doc?.package?.footnotes) return result;

  const fnLookup = new Map<number, Footnote>();
  for (const fn of doc.package.footnotes) {
    if (fn.noteType && fn.noteType !== 'normal') continue;
    fnLookup.set(fn.id, fn);
  }

  for (const [pageNumber, footnoteIds] of pageFootnoteMap) {
    const items: FootnoteRenderItem[] = [];
    for (const fnId of footnoteIds) {
      const fn = fnLookup.get(fnId);
      if (!fn) continue;
      const content = footnoteContentMap.get(fnId);
      const displayNum = content?.displayNumber ?? 0;
      items.push({
        displayNumber: String(displayNum),
        text: getFootnoteText(fn),
        content,
      });
    }
    if (items.length > 0) result.set(pageNumber, items);
  }

  return result;
}
