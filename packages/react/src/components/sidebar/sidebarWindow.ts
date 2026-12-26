/**
 * Visible-window predicate for the unified sidebar (issue #180).
 *
 * `resolveItemPositions` still resolves a y for *every* item — collision
 * avoidance needs the full list — but only cards that overlap the scroll
 * viewport (plus a generous overscan) are mounted. The maths lives here so it
 * can be unit-tested without a DOM.
 */

/**
 * Height assumed for a card that was never measured. Matches the fallback in
 * core's `resolveItemPositions` so the window sees the same sizes the layout
 * used.
 */
export const DEFAULT_SIDEBAR_CARD_HEIGHT = 80;

/**
 * Lists shorter than this are never windowed. With a handful of cards the
 * window bookkeeping costs more than the mount it saves, and keeping every
 * card mounted keeps them addressable by id (agent refs, navigation).
 */
export const SIDEBAR_WINDOW_MIN_ITEMS = 30;

export interface SidebarWindowEntry {
  id: string;
  /** Resolved card top in scroll-container (content) coordinates. */
  y: number;
  /** Card height in px — measured, or the item's estimated height. */
  height: number;
}

export interface SidebarWindowParams {
  /** Scroll container `scrollTop`, content coordinates. */
  scrollTop: number;
  /** Scroll container `clientHeight`. `<= 0` disables windowing. */
  clientHeight: number;
  /** Extra px rendered above and below the viewport (e.g. one viewport height). */
  overscan: number;
  /** Ids that must stay mounted regardless of position (expanded, focused). */
  keepIds?: Iterable<string>;
  /** Override the minimum list size for windowing (default: {@link SIDEBAR_WINDOW_MIN_ITEMS}). */
  minItems?: number;
}

/**
 * Returns the ids to mount, or `null` when windowing does not apply — unknown
 * viewport (`clientHeight <= 0`) or a list too short to bother with. `null`
 * means "mount everything".
 */
export function computeVisibleSidebarIds(
  entries: readonly SidebarWindowEntry[],
  params: SidebarWindowParams
): Set<string> | null {
  const { scrollTop, clientHeight, overscan, keepIds } = params;
  if (clientHeight <= 0) return null;
  if (entries.length < (params.minItems ?? SIDEBAR_WINDOW_MIN_ITEMS)) return null;

  const pad = Math.max(0, overscan);
  const top = scrollTop - pad;
  const bottom = scrollTop + clientHeight + pad;

  const visible = new Set<string>(keepIds ?? []);
  for (const entry of entries) {
    if (entry.y + entry.height >= top && entry.y <= bottom) visible.add(entry.id);
  }
  return visible;
}
