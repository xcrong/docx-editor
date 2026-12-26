<script lang="ts">
import { defineComponent, h, type PropType, type VNodeChild } from 'vue';
import { AgentPanel } from '@xcrong/docx-editor-agents/vue';
import { useTranslation } from '../../i18n';
import type { AgentPanelOptions } from './types';

/**
 * Vue twin of React's `LocalizedAgentPanel.tsx`: binds localised labels from
 * `useTranslation` onto the agents package's `<AgentPanel>` and forwards the
 * consumer's `render({ close })` output to its default slot. Written as a
 * render-function component because `render`/`icon` are `VNodeChild` values
 * that a template cannot place without a wrapper.
 */
export default defineComponent({
  name: 'LocalizedAgentPanel',
  props: {
    agentPanel: { type: Object as PropType<AgentPanelOptions>, required: true },
    closed: { type: Boolean, default: false },
  },
  emits: {
    close: () => true,
  },
  setup(props, { emit }) {
    const { t } = useTranslation();
    return () => {
      const onClose = () => emit('close');
      const slots: Record<string, () => VNodeChild> = {
        default: () => props.agentPanel.render({ close: onClose }),
      };
      if (props.agentPanel.icon != null) {
        slots.icon = () => props.agentPanel.icon;
      }
      return h(
        AgentPanel,
        {
          title: props.agentPanel.title ?? t('agentPanel.defaultTitle'),
          closeLabel: t('agentPanel.close'),
          resizeHandleLabel: t('agentPanel.resizeHandle'),
          defaultWidth: props.agentPanel.defaultWidth,
          minWidth: props.agentPanel.minWidth,
          maxWidth: props.agentPanel.maxWidth,
          closed: props.closed,
          onClose,
        },
        slots
      );
    };
  },
});
</script>
