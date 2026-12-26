import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { ref, shallowRef } from 'vue';
import type { EditorView } from 'prosemirror-view';
import { useContextMenus } from './useContextMenus';
import { useHostClipboardCallbacks } from './useHostClipboardCallbacks';
import type { ImageSelectionInfo } from '../components/imageSelectionTypes';

/**
 * Issue #198: the `onPaste` prop must fire exactly once per paste.
 *
 * - The context menu reads the clipboard through `navigator.clipboard`, so its
 *   image and plain-text branches insert through a transaction and fire no DOM
 *   `paste` event — the handler reports those itself.
 * - Its rich-HTML branch re-dispatches a synthetic bubbling `paste` event on
 *   the view, which the container listener `useHostClipboardCallbacks` installs
 *   turns into the prop — reporting it in the handler too would double-call.
 * - Keyboard paste is a DOM `paste` event, so only the container listener runs.
 */

/** Minimal stub so `pasteFromClipboard`'s image branch can finish in bun. */
class FakeFileReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL(): void {
    this.result = 'data:image/png;base64,AAAA';
    this.onload?.();
  }
}

class FakeImage {
  naturalWidth = 8;
  naturalHeight = 4;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    this.onload?.();
  }
  get src(): string {
    return '';
  }
}

class FakeDataTransfer {
  items = { add: () => {} };
}

class FakeClipboardEvent {
  type: string;
  clipboardData: unknown;
  constructor(type: string, init?: { clipboardData?: unknown }) {
    this.type = type;
    this.clipboardData = init?.clipboardData;
  }
}

const originals = new Map<string, { present: boolean; value: unknown }>();

function stubGlobal(name: string, value: unknown): void {
  if (!originals.has(name)) {
    originals.set(name, {
      present: name in globalThis,
      value: (globalThis as unknown as Record<string, unknown>)[name],
    });
  }
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

afterEach(() => {
  for (const [name, original] of originals) {
    if (original.present) {
      Object.defineProperty(globalThis, name, {
        value: original.value,
        configurable: true,
        writable: true,
      });
    } else {
      delete (globalThis as unknown as Record<string, unknown>)[name];
    }
  }
  originals.clear();
});

function clipboardItem(payload: Record<string, string>) {
  return {
    types: Object.keys(payload),
    getBlob: async (type: string) => new Blob([payload[type] ?? ''], { type }),
  };
}

function stubClipboard(items: unknown[], text = ''): void {
  stubGlobal('navigator', {
    clipboard: { read: async () => items, readText: async () => text },
  });
}

/** Container that also stands in for `view.dom`: a `paste` event dispatched on
 *  the view bubbles up to the container in the real editor. */
function fakeContainer() {
  const listeners = new Map<string, Set<() => void>>();
  const el = {
    addEventListener(type: string, handler: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(handler);
    },
    removeEventListener(type: string, handler: () => void) {
      listeners.get(type)?.delete(handler);
    },
    dispatchEvent(event: { type: string }) {
      for (const handler of [...(listeners.get(event.type) ?? [])]) handler();
      return true;
    },
  } as unknown as HTMLElement;
  return { el };
}

const dispatched: unknown[] = [];

beforeEach(() => {
  dispatched.length = 0;
});

function makeOpts(dom: HTMLElement, onPaste?: () => void) {
  let inserted = '';
  const tr = {
    insertText: (text: string) => {
      inserted += text;
      return { scrollIntoView: () => ({ inserted }) };
    },
    replaceSelectionWith: () => ({ inserted }),
  };
  const view = {
    dom,
    focus: () => {},
    dispatch: (transaction: unknown) => {
      dispatched.push(transaction);
    },
    state: {
      doc: { nodeAt: () => null },
      selection: { from: 0 },
      schema: {
        marks: {},
        nodes: {
          image: { create: (attrs: unknown) => ({ type: { name: 'image' }, attrs, nodeSize: 1 }) },
        },
      },
      tr,
    },
  } as unknown as EditorView;
  return {
    editorView: ref(view) as never,
    selectedImage: shallowRef(null) as never,
    zoom: ref(1),
    showImageProperties: ref(false),
    getCommands: () => ({}),
    clearOverlay: () => {},
    setPmSelection: () => {},
    resolvePos: () => null,
    openHyperlinkDialog: () => {},
    startAddComment: () => {},
    onPaste,
  };
}

/** Let `pasteFromClipboard`'s promise chain and its awaited blob reads settle. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const image: ImageSelectionInfo = {
  element: {} as HTMLElement,
  pmPos: 1,
  width: 10,
  height: 10,
};

describe('useContextMenus onPaste callback (#198)', () => {
  test('context-menu image paste fires onPaste once, with no DOM paste event', async () => {
    stubGlobal('FileReader', FakeFileReader);
    stubGlobal('Image', FakeImage);
    stubClipboard([clipboardItem({ 'image/png': 'binary' })]);

    let calls = 0;
    const container = fakeContainer();
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(container.el, () => {
        calls++;
      })
    );

    handleContextMenuAction('paste');
    await flush();
    expect(calls).toBe(1);
    // The image went straight into a transaction, no synthetic paste event.
    expect(dispatched.length).toBe(1);
  });

  test('context-menu text paste fires onPaste once', async () => {
    stubClipboard([clipboardItem({ 'text/plain': 'hello' })]);

    let calls = 0;
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(fakeContainer().el, () => {
        calls++;
      })
    );

    handleContextMenuAction('paste');
    await flush();
    expect(calls).toBe(1);
  });

  test('context-menu rich-HTML paste fires onPaste once, from the DOM paste event', async () => {
    stubGlobal('DataTransfer', FakeDataTransfer);
    stubGlobal('ClipboardEvent', FakeClipboardEvent);
    stubClipboard([clipboardItem({ 'text/html': '<p>hello</p>', 'text/plain': 'hello' })]);

    const container = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: { onPaste: () => calls.push('paste') },
      containers: [ref(container.el)],
    });

    const { handleContextMenuAction } = useContextMenus(
      makeOpts(container.el, () => calls.push('paste'))
    );
    handleContextMenuAction('paste');
    await flush();
    // One report: the handler stays silent because the synthetic event reached
    // the container listener.
    expect(calls).toEqual(['paste']);
  });

  test('paste as plain text fires onPaste once', async () => {
    stubClipboard([], 'hello');

    let calls = 0;
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(fakeContainer().el, () => {
        calls++;
      })
    );

    handleContextMenuAction('pasteAsPlainText');
    await flush();
    expect(calls).toBe(1);
  });

  test('an empty clipboard paste fires no onPaste', async () => {
    stubClipboard([], '');

    let calls = 0;
    const { handleContextMenuAction } = useContextMenus(
      makeOpts(fakeContainer().el, () => {
        calls++;
      })
    );

    handleContextMenuAction('pasteAsPlainText');
    await flush();
    expect(calls).toBe(0);
  });

  test('context-menu paste without an onPaste prop is a silent no-op', async () => {
    stubClipboard([clipboardItem({ 'text/plain': 'hello' })]);
    const { handleContextMenuAction } = useContextMenus(makeOpts(fakeContainer().el));
    handleContextMenuAction('paste');
    await flush();
    expect(dispatched.length).toBe(1);
  });

  test('pasting while an image is selected still fires onPaste once', async () => {
    // Unlike cut/copy, paste has no image-specific branch: it reads the same
    // clipboard path.
    stubClipboard([clipboardItem({ 'text/plain': 'hello' })]);

    let calls = 0;
    const opts = makeOpts(fakeContainer().el, () => {
      calls++;
    });
    opts.selectedImage = shallowRef(image) as never;
    const { handleContextMenuAction } = useContextMenus(opts);

    handleContextMenuAction('paste');
    await flush();
    expect(calls).toBe(1);
  });
});
