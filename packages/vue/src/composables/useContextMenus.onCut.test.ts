import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ref, shallowRef } from 'vue';
import type { EditorView } from 'prosemirror-view';
import { useContextMenus } from './useContextMenus';
import { useHostClipboardCallbacks } from './useHostClipboardCallbacks';
import type { ImageSelectionInfo } from '../components/imageSelectionTypes';

/**
 * Issue #196: the `onCut` prop must fire exactly once per cut.
 *
 * - Image cut writes the clipboard through `copyImageToClipboard`
 *   (`navigator.clipboard.write`), which fires no DOM `cut` event — the
 *   context-menu handler reports it itself.
 * - Text cut goes through `document.execCommand('cut')`, which does fire a
 *   bubbling `cut` event that `useHostClipboardCallbacks` catches — reporting
 *   it in the handler too would double-call.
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
let onExecCommand: ((cmd: string) => void) | null = null;

beforeEach(() => {
  execCommands.length = 0;
  onExecCommand = null;
  originalDocument = globalThis.document;
  (globalThis as { document: unknown }).document = {
    execCommand: (cmd: string) => {
      execCommands.push(cmd);
      onExecCommand?.(cmd);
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

const imageNode = {
  type: { name: 'image' },
  nodeSize: 1,
  attrs: { src: 'pixel.png', width: 10, height: 10, wrapType: 'inline' },
};

const dispatched: unknown[] = [];

function makeOpts(selectedImage: ImageSelectionInfo | null, onCut?: () => void) {
  const view = {
    focus: () => {},
    dispatch: (tr: unknown) => {
      dispatched.push(tr);
    },
    state: {
      doc: { nodeAt: () => (selectedImage ? imageNode : null) },
      tr: { delete: (from: number, to: number) => ({ deleted: [from, to] }) },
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
    onCut,
  };
}

const image: ImageSelectionInfo = {
  element: {} as HTMLElement,
  pmPos: 1,
  width: 10,
  height: 10,
};

/** Stand-in for the hidden-PM container: `cut` events bubble to it. */
function fakeContainer() {
  const listeners = new Map<string, Set<() => void>>();
  return {
    el: {
      addEventListener(type: string, handler: () => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(handler);
      },
      removeEventListener(type: string, handler: () => void) {
        listeners.get(type)?.delete(handler);
      },
    } as unknown as HTMLElement,
    fire(type: 'copy' | 'cut') {
      for (const handler of [...(listeners.get(type) ?? [])]) handler();
    },
  };
}

describe('useContextMenus onCut callback (#196)', () => {
  test('context-menu cut of a selected image fires onCut once', () => {
    let calls = 0;
    const opts = makeOpts(image, () => {
      calls++;
    });
    const { handleContextMenuAction } = useContextMenus(opts);

    handleContextMenuAction('cut');
    expect(calls).toBe(1);
    // The image is removed and no `execCommand('cut')` ran (that branch is the
    // text path, and it would have fired a competing DOM `cut` event).
    expect(execCommands).toEqual([]);
    expect(opts.selectedImage.value).toBeNull();
  });

  test('text cut leaves onCut to the DOM cut event path', () => {
    let calls = 0;
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(null, () => {
        calls++;
      })
    );

    handleContextMenuAction('cut');
    expect(execCommands).toEqual(['cut']);
    expect(calls).toBe(0);
  });

  test('a text cut fires onCut exactly once, from the DOM cut event', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: { onCut: () => calls.push('cut') },
      containers: [ref(container.el)],
    });
    // `execCommand('cut')` dispatches a bubbling `cut` event on the focused
    // hidden PM; the container listener is what turns it into the prop.
    onExecCommand = (cmd) => {
      if (cmd === 'cut') container.fire('cut');
    };

    const { handleContextMenuAction } = useContextMenus(makeOpts(null, () => calls.push('cut')));
    handleContextMenuAction('cut');
    expect(calls).toEqual(['cut']);
  });

  test('context-menu cut without an onCut prop is a silent no-op', () => {
    const { handleContextMenuAction } = useContextMenus(makeOpts(image));
    expect(() => handleContextMenuAction('cut')).not.toThrow();
    expect(execCommands).toEqual([]);
  });
});
