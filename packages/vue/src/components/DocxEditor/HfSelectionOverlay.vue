<!--
  Header/footer selection overlay: blue highlight rects for a drag-selected
  range plus the blinking caret. Coords are viewport-relative (position: fixed),
  recomputed on every HF transaction and on scroll/resize — see `useHfOverlay`.
  Extracted from `DocxEditor.vue` (eslint max-lines).
-->
<template>
  <template v-if="active">
    <div
      v-for="(rect, i) in rects"
      :key="`hf-sel-${i}-${rect.top}-${rect.left}`"
      class="vue-hf-sel-rect"
      aria-hidden="true"
      :style="{
        position: 'fixed',
        top: `${rect.top}px`,
        left: `${rect.left}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        background: 'var(--doc-selection)',
        pointerEvents: 'none',
        zIndex: 9998,
      }"
    />
    <div v-if="caret" aria-hidden="true" :style="caretStyle(caret)" />
  </template>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue';
import type { HfCaretRect, HfSelectionRect } from '../../utils/domQueries';

defineProps<{
  /** True while a header/footer edit session is active (`hfEdit != null`). */
  active: boolean;
  rects: HfSelectionRect[];
  caret: HfCaretRect | null;
}>();

function caretStyle(caret: HfCaretRect): CSSProperties {
  return {
    position: 'fixed',
    top: `${caret.top}px`,
    left: `${caret.left}px`,
    width: '2px',
    height: `${caret.height}px`,
    background: '#4285f4',
    pointerEvents: 'none',
    zIndex: 9999,
    animation: 'hf-caret-blink 1.06s steps(1) infinite',
  };
}
</script>
