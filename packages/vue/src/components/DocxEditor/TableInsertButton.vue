<!--
  Table quick-action "+" button — appears on hover near a table edge. Hovering
  the button cancels the hide-debounce so the user can actually reach it.
  Extracted from `DocxEditor.vue` (eslint max-lines).
-->
<template>
  <button
    type="button"
    class="docx-editor-vue__table-insert-btn"
    :style="{ left: button.x + 'px', top: button.y + 'px' }"
    :title="label"
    :aria-label="label"
    @mousedown="emit('insert', $event)"
    @mouseenter="emit('hold')"
    @mouseleave="emit('dismiss')"
  >
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { TableInsertButton as TableInsertButtonState } from '../../composables/usePagesPointer';

const props = defineProps<{ button: TableInsertButtonState }>();

const emit = defineEmits<{
  (e: 'insert', event: MouseEvent): void;
  /** Pointer is on the button — cancel the pending hide-debounce. */
  (e: 'hold'): void;
  (e: 'dismiss'): void;
}>();

const label = computed(() =>
  props.button.type === 'row' ? 'Insert row below' : 'Insert column to the right'
);
</script>
