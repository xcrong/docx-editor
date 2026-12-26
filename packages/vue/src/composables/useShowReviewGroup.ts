/**
 * Visibility gate for the toolbar's tracked-changes review group.
 *
 * Mirrors React: the group shows when the host wires any `review-*` listener,
 * except in `viewing` mode or when the sidebar is closed
 * (`commentsSidebarOpen === false`), unless `showReviewControls` overrides.
 *
 * Two Vue gotchas live here: (1) `useAttrs()` cannot be used — declared emit
 * listeners are excluded from attrs by `setFullProps` (`!isEmitListener`
 * guard), so `vnode.props` (raw props, listeners included) is the only read
 * that sees them. (2) Presence must be read via `'showReviewControls' in
 * vnodeProps` — Vue Boolean-casts an absent optional boolean prop to `false`,
 * so `props.showReviewControls !== undefined` would always be true and
 * permanently hide the group.
 *
 * Extracted from `Toolbar.vue` (eslint max-lines). Must be called during
 * component setup — it reads `getCurrentInstance()`.
 */
import {
  computed,
  getCurrentInstance,
  type ComputedRef,
  type ComponentInternalInstance,
} from 'vue';

export interface ShowReviewGroupProps {
  showReviewControls?: boolean;
  editorMode?: string;
  commentsSidebarOpen?: boolean;
}

export function useShowReviewGroup(props: ShowReviewGroupProps): ComputedRef<boolean> {
  const instance: ComponentInternalInstance | null = getCurrentInstance();
  return computed(() => {
    const vnodeProps = instance?.vnode.props ?? {};
    // Explicit opt-in/opt-out wins.
    if ('showReviewControls' in vnodeProps) return !!props.showReviewControls;
    const hasListeners = !!(
      vnodeProps.onReviewAccept ||
      vnodeProps.onReviewReject ||
      vnodeProps.onReviewAcceptAll ||
      vnodeProps.onReviewRejectAll ||
      vnodeProps.onReviewPrev ||
      vnodeProps.onReviewNext
    );
    // `viewing` is read-only: hide the group. `editing`/`suggesting` (and an
    // absent `editorMode`, for standalone `<Toolbar>` use) keep the legacy
    // listener-sniffing behavior. A closed sidebar hides the group; an absent
    // `commentsSidebarOpen` (standalone use) keeps legacy behavior.
    if (props.editorMode !== undefined)
      return props.editorMode !== 'viewing' && props.commentsSidebarOpen !== false && hasListeners;
    return props.commentsSidebarOpen !== false && hasListeners;
  });
}
