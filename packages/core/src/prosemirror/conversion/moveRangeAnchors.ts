/**
 * Move-revision range anchors — the positional side-channel that carries
 * `w:moveFromRangeStart/End` and `w:moveToRangeStart/End` through ProseMirror.
 *
 * The four markers bracket a moved span (ECMA-376 §17.13.5.22–25) and have no
 * ProseMirror node form: they are bookmark-like, zero-width anchors. Like
 * `bookmarks`, they ride on paragraph attrs, but unlike `bookmarks` — which
 * are always re-emitted at the paragraph boundary — these carry an `at` offset
 * so the two directions of the conversion re-place them at the same spot in
 * source order, with `w:id` / `w:name` intact.
 *
 * `at` is a *text* offset (characters, not PM children) measured with
 * {@link paragraphContentTextLength} on both sides, so run coalescing in
 * `fromProseDoc` cannot shift an anchor.
 */

import type { ParagraphContent } from '../../types/document';
import type { MoveRangeMarker } from '../schema/nodes';
import { paragraphContentTextLength } from './paragraphContentText';

type MarkerContent = Extract<
  ParagraphContent,
  {
    type: 'moveFromRangeStart' | 'moveFromRangeEnd' | 'moveToRangeStart' | 'moveToRangeEnd';
  }
>;

function isMoveRangeMarkerContent(item: ParagraphContent): item is MarkerContent {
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
  const markers: MoveRangeMarker[] = [];
  let offset = 0;
  for (const item of content) {
    if (isMoveRangeMarkerContent(item)) {
      const name = 'name' in item ? item.name : undefined;
      markers.push({
        kind: item.type,
        id: item.id,
        ...(name != null ? { name } : {}),
        at: offset,
      });
      continue;
    }
    offset += paragraphContentTextLength(item);
  }
  return markers;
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
  if (!markers || markers.length === 0) return content;

  // Stable by (offset, source index): ties keep the order the markers were
  // written in, which is the nesting order for a start/end pair on the same
  // boundary.
  const ordered = markers
    .filter((marker): marker is MoveRangeMarker => !!marker && typeof marker.at === 'number')
    .map((marker, index) => ({ marker, index }))
    .sort((a, b) => a.marker.at - b.marker.at || a.index - b.index)
    .map((entry) => entry.marker);
  if (ordered.length === 0) return content;

  const result: ParagraphContent[] = [];
  let next = 0;
  let offset = 0;
  for (const item of content) {
    while (next < ordered.length && ordered[next]!.at <= offset) {
      result.push(markerToContent(ordered[next]!));
      next++;
    }
    result.push(item);
    offset += paragraphContentTextLength(item);
  }
  while (next < ordered.length) {
    result.push(markerToContent(ordered[next]!));
    next++;
  }
  return result;
}
