/**
 * Render-fn slot for the `pluginOverlays` prop. Vue templates can't render a
 * `VNodeChild` handed in through a prop directly (interpolation stringifies
 * it), so the content is resolved and returned from a render function — the
 * same shape `toolbarExtra` / `renderLogo` use.
 */
import { defineComponent, type PropType, type VNodeChild } from 'vue';

/** Overlay content: a ready VNode, or a thunk producing one. */
export type PluginOverlays = VNodeChild | (() => VNodeChild);

/**
 * Resolve the `pluginOverlays` prop to something renderable. A thunk is called
 * on every render so its output can track reactive state; anything else
 * (VNode, array, string, number) renders as-is. `null` / `undefined` render
 * nothing.
 */
export function resolvePluginOverlays(value: PluginOverlays | undefined): VNodeChild {
  if (typeof value === 'function') return value();
  return value ?? null;
}

export default defineComponent({
  name: 'PluginOverlaysSlot',
  props: {
    // `null` accepts any value — the prop is a VNodeChild union, not a runtime
    // type Vue can validate.
    content: { type: null as unknown as PropType<PluginOverlays>, default: undefined },
  },
  setup(props) {
    return () => resolvePluginOverlays(props.content);
  },
});
