import type { ImageRun, WrapTextDirection } from '../layout-engine/types';
import { isFloatingWrapType, isWrapNone, wrapsAroundText } from '../docx/wrapTypes';

/**
 * Whether a floating image record reserves space in the text-wrap calculation.
 * Records reaching this predicate have already passed `isFloatingImageRun`, so
 * `wrapType=undefined` implies a `cssFloat`-driven float that wraps text.
 */
export function floatingImageWrapsText(img: { wrapType?: string }): boolean {
  return !isWrapNone(img.wrapType) && img.wrapType !== 'topAndBottom';
}

export function floatingImageIsBehindDoc(img: { wrapType?: string }): boolean {
  return img.wrapType === 'behind';
}

/**
 * Vertical anchor kinds that pin an object to the page/margin rather than to
 * the surrounding paragraph (`wp:positionV wp:relativeFrom`).
 */
const PAGE_ANCHORED_VERTICAL = [
  'page',
  'margin',
  'topMargin',
  'bottomMargin',
  'insideMargin',
  'outsideMargin',
] as const;

/**
 * True for a `topAndBottom` anchored image pinned to the page/margin (e.g. a
 * banner at the top of the page) rather than to its anchor paragraph.
 *
 * Such an image is positioned by the shared anchored-object resolver, not by
 * paragraph flow: the measure pipeline reserves a full-width band at the
 * resolved Y (see `extractImageZonesFromParagraph`) and the painter places the
 * image there — mirroring a `topAndBottom` text box. Paragraph-relative
 * `topAndBottom` images keep the in-flow block-image layout.
 */
export function isPageAnchoredTopAndBottomImage(run: ImageRun): boolean {
  if (run.wrapType !== 'topAndBottom') return false;
  const relativeTo = run.position?.vertical?.relativeTo;
  return !!relativeTo && (PAGE_ANCHORED_VERTICAL as readonly string[]).includes(relativeTo);
}

/**
 * Check if an image run is a floating image positioned at page/cell level.
 *
 * `topAndBottom` images anchored to the page/margin count as floating: they are
 * painted at their resolved anchor and reserve a band, not a paragraph line.
 */
export function isFloatingImageRun(run: ImageRun): boolean {
  if (isFloatingWrapType(run.wrapType)) return true;
  if (isPageAnchoredTopAndBottomImage(run)) return true;
  return run.displayMode === 'float';
}

/**
 * Check if a floating image should create text wrapping exclusion zones.
 * wrapNone images (`behind` / `inFront`) are positioned floats but do not
 * shrink line widths; text paints over or under them.
 */
export function isTextWrappingFloatingImageRun(run: ImageRun): boolean {
  if (isWrapNone(run.wrapType) || run.wrapType === 'topAndBottom') return false;
  if (wrapsAroundText(run.wrapType)) return true;
  return run.displayMode === 'float' && run.cssFloat !== 'none';
}

export function imageWrapTextFromCssFloat(cssFloat: ImageRun['cssFloat']): WrapTextDirection {
  if (cssFloat === 'left') return 'right';
  if (cssFloat === 'right') return 'left';
  return 'bothSides';
}
