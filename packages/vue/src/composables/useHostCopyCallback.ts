/**
 * Fires the host-facing `onCopy` prop when the user copies document content.
 *
 * The listener sits on the editor's content containers (the hidden ProseMirror
 * host and the painted pages) rather than the component root, so copies from
 * chrome inputs — dialogs, the rename field — never fire it. `copy` bubbles,
 * which covers both the hidden view's keyboard copy and the context-menu
 * `execCommand('copy')` path.
 *
 * The callback is read off `props` at call time so a swapped callback is
 * honored (#720 pattern). Header/footer copies go through the off-screen HF
 * host that the engine appends to `<body>`, outside these containers. (#195)
 */

import { watch, type Ref } from 'vue';
import type { DocxEditorProps } from '../components/DocxEditor/types';

export interface UseHostCopyCallbackOptions {
  props: Pick<DocxEditorProps, 'onCopy'>;
  /** Containers whose copy events count as document-content copy. */
  containers: ReadonlyArray<Ref<HTMLElement | null>>;
}

export function useHostCopyCallback({ props, containers }: UseHostCopyCallbackOptions): void {
  for (const container of containers) {
    watch(
      container,
      (el, _prev, onCleanup) => {
        if (!el) return;
        const handler = () => props.onCopy?.();
        el.addEventListener('copy', handler);
        onCleanup(() => el.removeEventListener('copy', handler));
      },
      { immediate: true, flush: 'sync' }
    );
  }
}
