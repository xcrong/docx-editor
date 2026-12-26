/**
 * Custom XML range anchors — the positional side-channel that carries
 * `w:customXmlInsRangeStart/End`, `…Del…`, `…MoveFrom…` and `…MoveTo…`
 * through ProseMirror (ECMA-376 `EG_RangeMarkupElements`, wml.xsd:994-1001).
 *
 * Tier-3 fidelity from the `tracked-structural-changes` design: these markers
 * are preserved opaquely. Word writes them around custom XML markup whose
 * change was tracked; nothing in the editor authors, renders, or accepts them,
 * but they must re-emit on save so a third party's tracking is not stripped —
 * which is exactly what happened before this channel existed (the paragraph
 * parser dropped the eight elements outright).
 */

import type {
  ParagraphContent,
  CustomXmlRangeStart,
  CustomXmlRangeEnd,
} from '../../types/document';
import type { CustomXmlRangeMarker } from '../schema/nodes';
import { applyRangeAnchors, collectRangeAnchors } from './rangeAnchorChannel';

type MarkerContent = CustomXmlRangeStart | CustomXmlRangeEnd;

const CUSTOM_XML_RANGE_TYPES = new Set<string>([
  'customXmlInsRangeStart',
  'customXmlInsRangeEnd',
  'customXmlDelRangeStart',
  'customXmlDelRangeEnd',
  'customXmlMoveFromRangeStart',
  'customXmlMoveFromRangeEnd',
  'customXmlMoveToRangeStart',
  'customXmlMoveToRangeEnd',
]);

function isCustomXmlRangeMarkerContent(item: ParagraphContent): boolean {
  return CUSTOM_XML_RANGE_TYPES.has(item.type);
}

/**
 * Collect every custom XML range marker in `content` as PM paragraph-attr
 * entries, in source order with its text offset.
 */
export function collectCustomXmlRangeMarkers(
  content: readonly ParagraphContent[]
): CustomXmlRangeMarker[] {
  return collectRangeAnchors(content, isCustomXmlRangeMarkerContent, (item, at) => {
    const marker = item as MarkerContent;
    return {
      kind: marker.type,
      id: marker.id,
      ...('author' in marker ? { author: marker.author } : {}),
      ...('date' in marker && marker.date ? { date: marker.date } : {}),
      at,
    };
  });
}

function markerToContent(marker: CustomXmlRangeMarker): ParagraphContent {
  // A `*RangeEnd` marker (`CT_Markup`) carries only `w:id`; author/date belong
  // to its paired `*RangeStart` (`CT_TrackChange`). The casts narrow the
  // eight-member kind union onto the matching model half.
  if (marker.kind.endsWith('RangeEnd')) {
    return { type: marker.kind, id: marker.id } as CustomXmlRangeEnd;
  }
  return {
    type: marker.kind,
    id: marker.id,
    author: marker.author ?? '',
    ...(marker.date ? { date: marker.date } : {}),
  } as CustomXmlRangeStart;
}

/**
 * Re-insert the anchors recorded on `ParagraphAttrs.customXmlRangeMarkers` into
 * the converted content array at their text offsets. Markers whose offset no
 * longer exists (content shrank) clamp to the end rather than vanishing.
 */
export function applyCustomXmlRangeMarkers(
  content: ParagraphContent[],
  markers: readonly CustomXmlRangeMarker[] | null | undefined
): ParagraphContent[] {
  return applyRangeAnchors(content, markers, markerToContent);
}
