/**
 * Zero-width range-anchor channel — the placement logic shared by every
 * paragraph content item that has no ProseMirror node form but must survive
 * the Document ↔ PM round trip: move-revision range markers
 * (`moveRangeAnchors.ts`) and custom XML range markers
 * (`customXmlRangeAnchors.ts`).
 *
 * Such a marker is a bookmark-like anchor that brackets a span. Like
 * `bookmarks` it rides on paragraph attrs, but unlike `bookmarks` — which are
 * always re-emitted at the paragraph boundary — it carries an `at` offset so
 * both directions of the conversion re-place it at the same spot in source
 * order.
 *
 * `at` is a *text* offset (characters, not PM children) measured with
 * {@link paragraphContentTextLength} on both sides, so run coalescing in
 * `fromProseDoc` cannot shift an anchor.
 */

import type { ParagraphContent } from '../../types/document';
import { paragraphContentTextLength, splitRunAtTextOffset } from './paragraphContentText';

/** What every anchor on the channel carries: its `w:id` and its text offset. */
export interface RangeAnchor {
  id: number;
  /** Text offset within the paragraph that the marker precedes. */
  at: number;
}

/**
 * Collect every anchor in `content` that `isAnchor` claims. Source order is
 * preserved; anchors themselves contribute no text length, so several at the
 * same boundary keep their relative order.
 */
export function collectRangeAnchors<A extends RangeAnchor>(
  content: readonly ParagraphContent[],
  isAnchor: (item: ParagraphContent) => boolean,
  toAnchor: (item: ParagraphContent, at: number) => A
): A[] {
  const anchors: A[] = [];
  let offset = 0;
  for (const item of content) {
    if (isAnchor(item)) {
      anchors.push(toAnchor(item, offset));
      continue;
    }
    offset += paragraphContentTextLength(item);
  }
  return anchors;
}

/**
 * Re-insert the anchors recorded on a paragraph attr into the converted content
 * array at their text offsets. An anchor that falls inside a run's text splits
 * that run at the offset (Word writes the same run boundary around such a
 * marker), so the range keeps its exact span; anchors inside a non-run item
 * (hyperlink, field, SDT) clamp to that item's boundary. Anchors whose offset
 * no longer exists — content shrank — clamp to the end rather than vanishing.
 */
export function applyRangeAnchors<A extends RangeAnchor>(
  content: ParagraphContent[],
  anchors: readonly A[] | null | undefined,
  toContent: (anchor: A) => ParagraphContent
): ParagraphContent[] {
  if (!anchors || anchors.length === 0) return content;

  // Stable by (offset, source index): ties keep the order the anchors were
  // written in, which is the nesting order for a start/end pair on the same
  // boundary.
  const ordered = anchors
    .filter((anchor) => !!anchor && typeof anchor.at === 'number')
    .map((anchor, index) => ({ anchor, index }))
    .sort((a, b) => a.anchor.at - b.anchor.at || a.index - b.index)
    .map((entry) => entry.anchor);
  if (ordered.length === 0) return content;

  const result: ParagraphContent[] = [];
  let next = 0;
  let offset = 0;
  // Push every pending anchor whose offset is at or before `boundary`.
  const flushUpTo = (boundary: number): void => {
    while (next < ordered.length && ordered[next]!.at <= boundary) {
      result.push(toContent(ordered[next]!));
      next++;
    }
  };

  for (const item of content) {
    flushUpTo(offset);
    const length = paragraphContentTextLength(item);
    const end = offset + length;
    if (item.type !== 'run' || length === 0 || next >= ordered.length || ordered[next]!.at >= end) {
      // No anchor strictly inside this item — emit it whole.
      result.push(item);
      offset = end;
      continue;
    }
    let remainder = item;
    let cursor = offset;
    while (next < ordered.length && ordered[next]!.at < end) {
      const cut = Math.max(ordered[next]!.at - cursor, 0);
      const [left, right] = splitRunAtTextOffset(remainder, cut);
      if (left.content.length > 0) result.push(left);
      remainder = right;
      cursor += cut;
      flushUpTo(cursor);
    }
    if (remainder.content.length > 0) result.push(remainder);
    offset = end;
  }
  // Anchors past the last item (text shrank) clamp to the end.
  flushUpTo(Number.POSITIVE_INFINITY);
  return result;
}
