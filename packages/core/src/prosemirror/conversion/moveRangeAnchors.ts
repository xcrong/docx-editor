/**
 * Move-revision range anchors — the positional side-channel that carries
 * `w:moveFromRangeStart/End` and `w:moveToRangeStart/End` through ProseMirror.
 *
 * The four markers bracket a moved span (ECMA-376 §17.13.5.22–25) and have no
 * ProseMirror node form: they are bookmark-like, zero-width anchors. The
 * placement (text offsets, tie order, clamping) lives in the shared
 * `rangeAnchorChannel.ts`; this module only maps the move family to and from
 * its model entries.
 */

import type { ParagraphContent } from '../../types/document';
import type { MoveRangeMarker } from '../schema/nodes';
import { applyRangeAnchors, collectRangeAnchors } from './rangeAnchorChannel';

type MarkerContent = Extract<
  ParagraphContent,
  {
    type: 'moveFromRangeStart' | 'moveFromRangeEnd' | 'moveToRangeStart' | 'moveToRangeEnd';
  }
>;

function isMoveRangeMarkerContent(item: ParagraphContent): boolean {
  return (
    item.type === 'moveFromRangeStart' ||
    item.type === 'moveFromRangeEnd' ||
    item.type === 'moveToRangeStart' ||
    item.type === 'moveToRangeEnd'
  );
}

/**
 * Collect every move-range marker in `content` as PM paragraph-attr entries.
 * Source order is preserved; markers themselves contribute no text length, so
 * several markers at the same boundary keep their relative order.
 */
export function collectMoveRangeMarkers(content: readonly ParagraphContent[]): MoveRangeMarker[] {
  return collectRangeAnchors(content, isMoveRangeMarkerContent, (item, at) => {
    const marker = item as MarkerContent;
    const name = 'name' in marker ? marker.name : undefined;
    return {
      kind: marker.type,
      id: marker.id,
      ...(name != null ? { name } : {}),
      at,
    };
  });
}

function markerToContent(marker: MoveRangeMarker): MarkerContent {
  switch (marker.kind) {
    case 'moveFromRangeStart':
      return { type: 'moveFromRangeStart', id: marker.id, name: marker.name ?? '' };
    case 'moveFromRangeEnd':
      return { type: 'moveFromRangeEnd', id: marker.id };
    case 'moveToRangeStart':
      return { type: 'moveToRangeStart', id: marker.id, name: marker.name ?? '' };
    case 'moveToRangeEnd':
      return { type: 'moveToRangeEnd', id: marker.id };
  }
}

/**
 * Re-insert the anchors recorded on `ParagraphAttrs.moveRangeMarkers` into the
 * converted content array at their text offsets. Markers whose offset no
 * longer exists (content shrank) clamp to the end rather than vanishing.
 */
export function applyMoveRangeMarkers(
  content: ParagraphContent[],
  markers: readonly MoveRangeMarker[] | null | undefined
): ParagraphContent[] {
  return applyRangeAnchors(content, markers, markerToContent);
}
