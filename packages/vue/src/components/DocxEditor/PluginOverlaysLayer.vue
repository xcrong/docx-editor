<!--
  Passive overlay layer for the `pluginOverlays` prop (highlights, annotations).
  Same slot React renders: absolute inset over the pages, `pointer-events: none`,
  z-index 8 — above the image selection overlay and below the decoration layer
  so plugin marks never steal clicks or cover decorations.
-->
<template>
  <div class="paged-editor__plugin-overlays" :style="pluginOverlaysStyle">
    <PluginOverlaysSlot :content="content" />
  </div>
</template>

<script setup lang="ts">
import type { CSSProperties } from 'vue';
import PluginOverlaysSlot, { type PluginOverlays } from './pluginOverlaysSlot';

defineProps<{ content: PluginOverlays }>();

// Mirrors React's `pluginOverlaysStyles` (DocxEditor/internals/styles.ts):
// absolute over the pages container, no pointer capture, visible overflow so
// overlays can extend past the page edge, above painter chrome but below the
// sidebar.
const pluginOverlaysStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  pointerEvents: 'none',
  overflow: 'visible',
  zIndex: 8,
};
</script>
