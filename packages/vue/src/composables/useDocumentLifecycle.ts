/**
 * Document-load lifecycle — bridges the `documentBuffer` / `document`
 * props to `useFileIO`'s `loadDocumentBuffer` / `loadDocument` helpers,
 * resetting `sidebarAutoOpenedRef` on every swap so a freshly-loaded
 * doc gets the auto-open treatment. Also handles first-mount load.
 */

import { watch, onMounted, nextTick, type Ref } from 'vue';
import type { Document } from '@xcrong/docx-editor-core/types/document';
import type { DocxInput } from '@xcrong/docx-editor-core/utils';

/** Which prop-driven load a lifecycle event should run. */
export type DocumentLoadAction = 'buffer' | 'document' | 'none';

export interface DocumentLoadInput {
  /** `mount` is the first-mount load, `propChange` a watcher firing later. */
  phase: 'mount' | 'propChange';
  /** Mirrors React's `externalContent` prop (default false). */
  externalContent: boolean;
  hasBuffer: boolean;
  hasDocument: boolean;
}

/**
 * Gate for the prop-driven loads — the Vue counterpart of React's
 * `useDocumentLoader` effect (`if (externalContent) return;`).
 *
 * External-content mode never parses `documentBuffer`: the caller (e.g.
 * `ySyncPlugin`) owns the content. The `document` prop still seeds the
 * schema + shell, but only at mount — later `document` swaps are ignored so
 * a host re-rendering the seed can't clobber externally driven content.
 */
export function resolveDocumentLoad(input: DocumentLoadInput): DocumentLoadAction {
  if (input.externalContent) {
    return input.phase === 'mount' && input.hasDocument ? 'document' : 'none';
  }
  if (input.hasBuffer) return 'buffer';
  if (input.hasDocument) return 'document';
  return 'none';
}

export interface UseDocumentLifecycleOptions {
  documentBuffer: () => DocxInput | null;
  document: () => Document | null;
  /** React parity: treat `document` as a schema seed and skip the buffer load. */
  externalContent?: () => boolean;
  loadDocumentBuffer: (buffer: DocxInput) => Promise<void>;
  loadDocument: (doc: Document) => void;
  sidebarAutoOpenedRef: Ref<boolean>;
}

export function useDocumentLifecycle(opts: UseDocumentLifecycleOptions) {
  const isExternalContent = () => opts.externalContent?.() ?? false;

  async function loadBufferReset(buf: DocxInput) {
    opts.sidebarAutoOpenedRef.value = false;
    await opts.loadDocumentBuffer(buf);
  }

  function loadDocReset(doc: Document) {
    opts.sidebarAutoOpenedRef.value = false;
    opts.loadDocument(doc);
  }

  function apply(action: DocumentLoadAction, buffer: DocxInput | null, doc: Document | null) {
    if (action === 'buffer' && buffer) void loadBufferReset(buffer);
    else if (action === 'document' && doc) loadDocReset(doc);
  }

  watch(opts.documentBuffer, (buf) => {
    apply(
      resolveDocumentLoad({
        phase: 'propChange',
        externalContent: isExternalContent(),
        hasBuffer: !!buf,
        hasDocument: false,
      }),
      buf,
      null
    );
  });

  watch(opts.document, (doc) => {
    apply(
      resolveDocumentLoad({
        phase: 'propChange',
        externalContent: isExternalContent(),
        hasBuffer: false,
        hasDocument: !!doc,
      }),
      null,
      doc
    );
  });

  onMounted(async () => {
    await nextTick();
    const buffer = opts.documentBuffer();
    const doc = opts.document();
    apply(
      resolveDocumentLoad({
        phase: 'mount',
        externalContent: isExternalContent(),
        hasBuffer: !!buffer,
        hasDocument: !!doc,
      }),
      buffer,
      doc
    );
  });
}
