import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ref, shallowRef } from 'vue';
import type { EditorView } from 'prosemirror-view';
import { useContextMenus } from './useContextMenus';
import type { ImageSelectionInfo } from '../components/imageSelectionTypes';

/**
 * Issue #195: an image copy writes the clipboard through
 * `navigator.clipboard.write`, which fires no DOM `copy` event — so the
 * context-menu handler has to invoke the `onCopy` callback itself. Text copy
 * stays with the DOM event path (firing from both would double-call).
 */

interface TestGlobals {
  ClipboardItem?: unknown;
  navigator: Navigator;
}
const testGlobals = globalThis as unknown as TestGlobals;
const originalNavigator = testGlobals.navigator;
const originalClipboardItem = testGlobals.ClipboardItem;
let originalDocument: typeof globalThis.document | undefined;
const execCommands: string[] = [];

beforeEach(() => {
  execCommands.length = 0;
  originalDocument = globalThis.document;
  (globalThis as { document: unknown }).document = {
    execCommand: (cmd: string) => {
      execCommands.push(cmd);
      return true;
    },
  };
  testGlobals.ClipboardItem = class {
    data: Record<string, Blob>;
    constructor(data: Record<string, Blob>) {
      this.data = data;
    }
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { write: async () => {} } },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  (globalThis as { document: unknown }).document = originalDocument;
  Object.defineProperty(globalThis, 'navigator', {
    value: originalNavigator,
    configurable: true,
    writable: true,
  });
  if (originalClipboardItem === undefined) {
    delete testGlobals.ClipboardItem;
  } else {
    testGlobals.ClipboardItem = originalClipboardItem;
  }
});

function makeOpts(selectedImage: ImageSelectionInfo | null, onCopy?: () => void) {
  const view = {
    focus: () => {},
    state: {
      doc: {
        nodeAt: () =>
          selectedImage ? { type: { name: 'image' }, attrs: { src: 'pixel.png' } } : null,
      },
    },
  } as unknown as EditorView;
  return {
    editorView: ref(view) as never,
    selectedImage: shallowRef(selectedImage),
    zoom: ref(1),
    showImageProperties: ref(false),
    getCommands: () => ({}),
    clearOverlay: () => {},
    setPmSelection: () => {},
    resolvePos: () => null,
    openHyperlinkDialog: () => {},
    startAddComment: () => {},
    onCopy,
  };
}

const image: ImageSelectionInfo = {
  element: {} as HTMLElement,
  pmPos: 1,
  width: 10,
  height: 10,
};

describe('useContextMenus image copy onCopy callback (#195)', () => {
  test('context-menu copy of a selected image fires onCopy', () => {
    let calls = 0;
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(image, () => {
        calls++;
      })
    );
    handleContextMenuAction('copy');
    expect(calls).toBe(1);
  });

  test('text copy leaves onCopy to the DOM copy event path', () => {
    let calls = 0;
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(null, () => {
        calls++;
      })
    );
    handleContextMenuAction('copy');
    expect(execCommands).toEqual(['copy']);
    expect(calls).toBe(0);
  });
});
