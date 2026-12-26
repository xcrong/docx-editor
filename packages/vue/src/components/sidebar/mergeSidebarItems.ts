/**
 * Merge host-contributed sidebar items (`pluginSidebarItems`) into the
 * comment/tracked-change rail list so plugin cards share the same
 * `resolveItemPositions` collision pass as the built-in cards. Mirrors
 * React's `allSidebarItems` useMemo (DocxEditor.tsx:1487-1493): comment
 * items first, plugin items appended, duplicate ids skipped.
 */
import type { CommentSidebarItem } from '../../composables/useCommentSidebarItems';
import type { VueSidebarItem } from '../../plugin-api/types';

/**
 * Rail entry contributed by the host through `pluginSidebarItems`. Carries
 * the plugin item's anchoring fields plus the item itself so UnifiedSidebar
 * can call `plugin.render(props)` for the card content.
 */
export interface PluginSidebarRailItem {
  id: string;
  anchorPos: number;
  /**
   * Layout key the shared resolver looks the item's Y up under — the
   * plugin's own `anchorKey` when it has one, else a synthetic key computed
   * by `pluginAnchorKey`.
   */
  anchorKey: string;
  priority?: number;
  isTemporary?: boolean;
  fixedY?: number;
  estimatedHeight?: number;
  kind: 'plugin';
  plugin: VueSidebarItem;
}

export type SidebarRailItem = CommentSidebarItem | PluginSidebarRailItem;

/** Synthetic anchor-key prefix for plugin items without an `anchorKey`. */
export const PLUGIN_ANCHOR_KEY_PREFIX = 'plugin-anchor-';

/**
 * Effective anchor key for a plugin item. Plugins may pass a layout-engine
 * key (`comment-42`, `revision-7`) to re-use an existing anchor; without one
 * UnifiedSidebar resolves the item's PM `anchorPos` from the painted DOM and
 * files the Y under this key so the shared resolver finds it.
 */
export function pluginAnchorKey(item: Pick<VueSidebarItem, 'id' | 'anchorKey'>): string {
  return item.anchorKey ?? `${PLUGIN_ANCHOR_KEY_PREFIX}${item.id}`;
}

export function mergePluginSidebarItems(
  commentItems: readonly CommentSidebarItem[],
  pluginItems: readonly VueSidebarItem[] | null | undefined
): SidebarRailItem[] {
  const merged: SidebarRailItem[] = [...commentItems];
  if (!pluginItems || pluginItems.length === 0) return merged;
  // One card per id: a comment/tracked-change card wins over a plugin item
  // claiming the same id, and duplicate plugin ids collapse to the first.
  const seen = new Set(merged.map((item) => item.id));
  for (const plugin of pluginItems) {
    if (seen.has(plugin.id)) continue;
    seen.add(plugin.id);
    merged.push({
      id: plugin.id,
      anchorPos: plugin.anchorPos,
      anchorKey: pluginAnchorKey(plugin),
      priority: plugin.priority,
      isTemporary: plugin.isTemporary,
      fixedY: plugin.fixedY,
      estimatedHeight: plugin.estimatedHeight,
      kind: 'plugin',
      plugin,
    });
  }
  return merged;
}
