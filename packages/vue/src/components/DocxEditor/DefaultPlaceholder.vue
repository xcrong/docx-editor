<template>
  <div class="docx-editor-vue__placeholder">
    <svg
      width="64"
      height="64"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
    <div class="docx-editor-vue__placeholder-text">{{ t('errors.noDocumentLoaded') }}</div>
  </div>
</template>

<script setup lang="ts">
import { useTranslation } from '../../i18n';

const { t } = useTranslation();
</script>
