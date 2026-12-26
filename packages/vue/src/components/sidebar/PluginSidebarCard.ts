/**
 * Renders one host-contributed sidebar card by calling the plugin item's
 * `render(props)` VNode function — the Vue analogue of React's
 * `item.render({ isExpanded, onToggleExpand, measureRef })` call in
 * UnifiedSidebar.tsx:251-255.
 */
import { defineComponent, type PropType } from 'vue';
import type { SidebarItemRenderProps, VueSidebarItem } from '../../plugin-api/types';

export default defineComponent({
  name: 'PluginSidebarCard',
  props: {
    item: { type: Object as PropType<VueSidebarItem>, required: true },
    isExpanded: { type: Boolean, default: false },
    onToggleExpand: {
      type: Function as PropType<SidebarItemRenderProps['onToggleExpand']>,
      required: true,
    },
    measureRef: {
      type: Function as PropType<SidebarItemRenderProps['measureRef']>,
      required: true,
    },
  },
  setup(props) {
    return () => {
      const renderProps: SidebarItemRenderProps = {
        isExpanded: props.isExpanded,
        onToggleExpand: props.onToggleExpand,
        measureRef: props.measureRef,
      };
      return props.item.render(renderProps) ?? null;
    };
  },
});
