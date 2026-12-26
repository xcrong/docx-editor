// Vue mirror of packages/react/src/components/sidebar/resolveItemPositions.ts.
// React typed against ReactSidebarItem (which carries the React-only
// `render: (props) => ReactNode` field); Vue types against SidebarRailItem —
// the comment/tracked-change items from useCommentSidebarItems merged with
// the host's `pluginSidebarItems`. The pure layout algorithm lives in core.
import type { SidebarRailItem } from './mergeSidebarItems';
import {
  resolveItemPositions as coreResolveItemPositions,
  type ResolvedPosition as CoreResolvedPosition,
} from '@xcrong/docx-editor-core/plugin-api/resolveItemPositions';

export type ResolvedPosition = CoreResolvedPosition<SidebarRailItem>;
export const resolveItemPositions = coreResolveItemPositions<SidebarRailItem>;
