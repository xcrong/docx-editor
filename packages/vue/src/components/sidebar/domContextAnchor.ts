/**
 * Anchor resolution from a host-supplied `RenderedDomContext`
 * (`pluginRenderedDomContext`). This is the DOM fallback core's
 * `resolveItemPositions` runs as its third stage, kept here as a pure
 * helper because Vue's sidebar resolves anchors into pages-container
 * coords itself: its own `[data-comment-id]` / revision sweep and the
 * engine anchor map both land in post-zoom, scroll-adjusted space, while
 * `getRectsForRange` returns de-zoomed container-relative rects.
 */
import type { RenderedDomContext } from '@xcrong/docx-editor-core/plugin-api';

/**
 * Resolve a sidebar anchor Y from a host-supplied rendered DOM context.
 *
 * Returns the anchor's Y in pages-container coords (post-zoom,
 * scroll-adjusted — the space UnifiedSidebar's cards are positioned in),
 * or null when the context is absent or the position isn't painted.
 */
export function domContextAnchorY(
  context: RenderedDomContext | null | undefined,
  anchorPos: number,
  scrollTop: number
): number | null {
  if (!context) return null;
  const rects = context.getRectsForRange(anchorPos, anchorPos + 1);
  if (rects.length === 0) return null;
  // `getRectsForRange` divides by the context's zoom, so undo that before
  // adding the container's scroll offset.
  return rects[0].y * context.zoom + scrollTop;
}
