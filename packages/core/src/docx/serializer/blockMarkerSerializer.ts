/**
 * Block-level marker serialization.
 *
 * `w:bookmarkStart`/`w:bookmarkEnd` markers and `w:customXml` wrapper tags can
 * sit as direct children of a block container (`w:body`/`w:tc`/`w:sdtContent`/
 * `w:footnote`) between paragraphs/tables/SDTs (e.g.
 * `</w:p><w:bookmarkEnd/><w:p>`). The block content model has no slot for them,
 * so the parser rides them on the adjacent block via `leadingBlockMarkers` /
 * `trailingBlockMarkers` (see `BlockMarkerCollector`). This wrapper re-emits
 * them in their original position around the block's XML.
 */

import type { BlockMarker, CustomXmlStart } from '../../types/document';
import { serializeBookmarkStart, serializeBookmarkEnd } from './paragraphSerializer/content';
import { escapeXml } from './xmlUtils';

/** A block that may carry orphaned block-level markers. */
interface BlockWithMarkers {
  leadingBlockMarkers?: BlockMarker[];
  trailingBlockMarkers?: BlockMarker[];
}

/** Serialize a single block-level marker. */
function serializeBlockMarker(marker: BlockMarker): string {
  switch (marker.type) {
    case 'bookmarkStart':
      return serializeBookmarkStart(marker);
    case 'bookmarkEnd':
      return serializeBookmarkEnd(marker);
    case 'customXmlStart':
      return serializeCustomXmlStart(marker);
    case 'customXmlEnd':
      return '</w:customXml>';
  }
}

/**
 * Serialize a `w:customXml` open tag, re-emitting its attributes so the wrapper
 * round-trips. Values are escaped and names are checked against the XML name
 * grammar: both come from an attacker-controlled part, so neither may be
 * interpolated verbatim.
 */
function serializeCustomXmlStart(marker: CustomXmlStart): string {
  const attrs = Object.entries(marker.attributes ?? {})
    .filter(([name]) => /^[A-Za-z_][\w.:-]*$/.test(name))
    .map(([name, value]) => ` ${name}="${escapeXml(value)}"`)
    .join('');
  return `<w:customXml${attrs}>`;
}

/**
 * Wrap a block's serialized XML with its leading/trailing block-level bookmark
 * markers, reproducing the original `<w:bookmarkStart/><w:p>...</w:p><w:bookmarkEnd/>`
 * shape. A no-op for blocks without markers (the common case).
 */
export function wrapBlockMarkers(block: BlockWithMarkers, innerXml: string): string {
  const leading = block.leadingBlockMarkers;
  const trailing = block.trailingBlockMarkers;
  if (!leading?.length && !trailing?.length) return innerXml;

  const before = leading?.map(serializeBlockMarker).join('') ?? '';
  const after = trailing?.map(serializeBlockMarker).join('') ?? '';
  return `${before}${innerXml}${after}`;
}
