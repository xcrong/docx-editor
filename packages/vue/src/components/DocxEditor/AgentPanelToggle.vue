<!--
  AgentPanelToggle — Vue twin of React's
  `components/DocxEditor/AgentPanelToggle.tsx`. Toolbar toggle for the
  agent panel: active state, sparkle icon, optional badge overlaid at the
  top-right. The root `<button>` picks up `.basic-toolbar button` styling
  from Toolbar.vue's scoped CSS through Vue's parent scope-id on the
  child root.
-->
<template>
  <button
    type="button"
    :class="{ active }"
    :title="title"
    :aria-label="title"
    :aria-pressed="active"
    @mousedown.prevent
    @click="emit('click')"
  >
    <span :style="{ position: 'relative', display: 'inline-flex' }">
      <MaterialSymbol name="agent-sparkle" :size="20" />
      <span v-if="badge != null" data-testid="agent-panel-toggle-badge" :style="badgeStyle">
        <component :is="badgeRenderer" />
      </span>
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed, type VNodeChild } from 'vue';
import { useTranslation } from '../../i18n';
import MaterialSymbol from '../ui/MaterialSymbol.vue';

const props = withDefaults(
  defineProps<{
    active?: boolean;
    badge?: VNodeChild;
  }>(),
  { active: false, badge: undefined }
);

const emit = defineEmits<{ (e: 'click'): void }>();

const { t } = useTranslation();
const title = computed(() => t('agentPanel.toggle'));

// `badge` is a VNodeChild — render it through a functional component so
// strings, numbers, VNodes, and arrays all work.
const badgeRenderer = computed(() => () => props.badge);

const badgeStyle = {
  position: 'absolute' as const,
  top: '-4px',
  right: '-6px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '14px',
  height: '14px',
  padding: '0 3px',
  borderRadius: '7px',
  fontSize: '10px',
  fontWeight: 600,
  background: 'var(--doc-error)',
  color: 'var(--doc-on-primary)',
  lineHeight: 1,
};
</script>
