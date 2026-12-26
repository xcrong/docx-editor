/**
 * Header/footer out-of-flow classification — single source of truth for
 * "does this block advance the header/footer flow?".
 *
 * Three consumers must agree, or the band and the painted content desync:
 *
 *  - `contributesToHeaderFooterFlowHeight` — height that grows the band and
 *    pushes the body margin (`headerFooterMargins.ts`),
 *  - `calculateHeaderFooterVisualBounds` — container extent + cursor,
 *  - `renderHeaderFooterContent` — where each block is painted.
 *
 * Word grows the header/footer band from the story's IN-FLOW content only: a
 * positioned object (floating table `<w:tblpPr>`, anchored image block,
 * floating text box, `wp:anchor` image run) is placed on the page and does not
 * push the content that follows it. Such a block still extends the band's
 * visual extent so a tall float is not clipped, but it must not advance the
 * flow cursor — otherwise the in-flow content known to `flowHeight` overflows
 * the band and overlaps the body (#705/#735).
 *
 * One deliberate exception, matching the body pipeline: a `topAndBottom`
 * (`displayMode: 'block'`) text box reserves a full-width vertical band that
 * breaks text above and below, so it stays IN flow — it contributes to the
 * band height, advances the cursor, and stacks in the painter (see
 * `floatingTextBoxReservesBand` in `layout-engine/textBoxFlow.ts`).
 *
 * Structural breaks (`sectionBreak` / `pageBreak` / `columnBreak`) have no
 * extent at all: they neither contribute height nor move the cursor.
 */

import type { FlowBlock, ImageRun, Run, TextBoxBlock } from '../layout-engine/types';
import { isFloatingWrapType, wrapsAroundText } from '../docx/wrapTypes';
import { isPageAnchoredTopAndBottomImage } from '../layout-painter/floatingImageFlow';

/**
 * True when a header/footer text box is positioned (out of flow): `float`
 * display mode (`square`/`tight`/`through`/`behind`/`inFront`) or an OOXML
 * wrap type that anchors it. `topAndBottom` is NOT a float here — it reserves a
 * vertical band and stays in flow.
 */
function isHeaderFooterFloatTextBox(block: TextBoxBlock): boolean {
  return block.displayMode === 'float' || isFloatingWrapType(block.wrapType);
}

/**
 * True when a header/footer block advances the flow cursor — i.e. it is
 * in-flow content that contributes to the band height, stacks following blocks
 * below it, and is therefore counted by `contributesToHeaderFooterFlowHeight`.
 */
export function isHeaderFooterInFlowBlock(block: FlowBlock): boolean {
  switch (block.kind) {
    case 'paragraph':
      // Anchored image *runs* inside a paragraph are out of flow, but the
      // measurer skips them (`measureParagraph`), so they never inflate the
      // paragraph's own measured height — no per-run handling needed here.
      return true;
    case 'table':
      // A `<w:tblpPr>` floating table anchors at (tblpX, tblpY), not on the
      // cursor, so it must not stack the blocks that follow it (#382).
      return !block.floating;
    case 'image':
      // Inline images stack; page/paragraph-anchored (behind/inFront) do not.
      return !block.anchor?.isAnchored;
    case 'textBox':
      return !isHeaderFooterFloatTextBox(block);
    default:
      // sectionBreak / pageBreak / columnBreak carry no vertical extent.
      return false;
  }
}

/**
 * True when a paragraph image run is handed to the floating-image path: it
 * anchors to the page/margin and paints outside the HF flow. Gate on the same
 * predicate the measurer uses (`position && (float || wrapsAroundText)` in
 * `measureParagraph`, plus a `topAndBottom` image pinned to the page/margin
 * which the measurer treats as a positioned float), so positioned inline /
 * `topAndBottom` runs stay in flow both when measuring and when painting.
 */
export function isHeaderFooterFloatImageRun(run: Run): run is ImageRun {
  return (
    run.kind === 'image' &&
    !!run.position &&
    (run.displayMode === 'float' ||
      wrapsAroundText(run.wrapType) ||
      isPageAnchoredTopAndBottomImage(run))
  );
}
