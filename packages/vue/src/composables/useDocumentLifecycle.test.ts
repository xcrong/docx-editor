import { describe, expect, test, mock } from 'bun:test';
import { nextTick, ref } from 'vue';
import type { Document } from '@xcrong/docx-editor-core/types/document';
import { createEmptyDocument, type DocxInput } from '@xcrong/docx-editor-core/utils';
import {
  resolveDocumentLoad,
  useDocumentLifecycle,
  type UseDocumentLifecycleOptions,
} from './useDocumentLifecycle';

// The composable registers onMounted; outside setup() Vue logs a warning and
// skips the hook. Silence just that warning so test output stays clean — the
// mount decision itself is covered by `resolveDocumentLoad` below.
function setupSilenced<T>(fn: () => T): T {
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('onMounted')) return;
    (origWarn as (...a: unknown[]) => void)(...args);
  };
  try {
    return fn();
  } finally {
    console.warn = origWarn;
  }
}

const BUFFER: DocxInput = new Uint8Array([1, 2, 3]);

function makeHarness() {
  const documentBuffer = ref<DocxInput | null>(null);
  const document = ref<Document | null>(null);
  const externalContent = ref(false);
  const sidebarAutoOpenedRef = ref(false);
  const loadDocumentBuffer = mock(async (_buf: DocxInput) => {});
  const loadDocument = mock((_doc: Document) => {});

  const opts: UseDocumentLifecycleOptions = {
    documentBuffer: () => documentBuffer.value,
    document: () => document.value,
    externalContent: () => externalContent.value,
    loadDocumentBuffer,
    loadDocument,
    sidebarAutoOpenedRef,
  };

  return { documentBuffer, document, externalContent, loadDocumentBuffer, loadDocument, opts };
}

describe('resolveDocumentLoad (issue #192 externalContent gate)', () => {
  test('default mode: mount prefers the buffer, then the seed document', () => {
    expect(
      resolveDocumentLoad({
        phase: 'mount',
        externalContent: false,
        hasBuffer: true,
        hasDocument: true,
      })
    ).toBe('buffer');
    expect(
      resolveDocumentLoad({
        phase: 'mount',
        externalContent: false,
        hasBuffer: false,
        hasDocument: true,
      })
    ).toBe('document');
    expect(
      resolveDocumentLoad({
        phase: 'mount',
        externalContent: false,
        hasBuffer: false,
        hasDocument: false,
      })
    ).toBe('none');
  });

  test('default mode: prop swaps load whichever prop changed', () => {
    expect(
      resolveDocumentLoad({
        phase: 'propChange',
        externalContent: false,
        hasBuffer: true,
        hasDocument: false,
      })
    ).toBe('buffer');
    expect(
      resolveDocumentLoad({
        phase: 'propChange',
        externalContent: false,
        hasBuffer: false,
        hasDocument: true,
      })
    ).toBe('document');
  });

  test('externalContent: the buffer is never loaded, even at mount', () => {
    expect(
      resolveDocumentLoad({
        phase: 'mount',
        externalContent: true,
        hasBuffer: true,
        hasDocument: false,
      })
    ).toBe('none');
  });

  test('externalContent: the seed document builds the shell once, at mount', () => {
    expect(
      resolveDocumentLoad({
        phase: 'mount',
        externalContent: true,
        hasBuffer: true,
        hasDocument: true,
      })
    ).toBe('document');
    // Later document swaps must not clobber externally driven content.
    expect(
      resolveDocumentLoad({
        phase: 'propChange',
        externalContent: true,
        hasBuffer: false,
        hasDocument: true,
      })
    ).toBe('none');
  });
});

describe('useDocumentLifecycle prop watchers', () => {
  test('default mode: buffer and document swaps load', async () => {
    const h = makeHarness();
    setupSilenced(() => useDocumentLifecycle(h.opts));

    h.documentBuffer.value = BUFFER;
    await nextTick();
    expect(h.loadDocumentBuffer).toHaveBeenCalledTimes(1);

    h.document.value = createEmptyDocument();
    await nextTick();
    expect(h.loadDocument).toHaveBeenCalledTimes(1);
  });

  test('externalContent: neither prop swap reloads', async () => {
    const h = makeHarness();
    h.externalContent.value = true;
    setupSilenced(() => useDocumentLifecycle(h.opts));

    h.documentBuffer.value = BUFFER;
    h.document.value = createEmptyDocument();
    await nextTick();
    expect(h.loadDocumentBuffer).not.toHaveBeenCalled();
    expect(h.loadDocument).not.toHaveBeenCalled();
  });

  test('externalContent flipping true mid-life gates later swaps', async () => {
    const h = makeHarness();
    setupSilenced(() => useDocumentLifecycle(h.opts));

    h.externalContent.value = true;
    h.documentBuffer.value = BUFFER;
    await nextTick();
    expect(h.loadDocumentBuffer).not.toHaveBeenCalled();
  });
});
