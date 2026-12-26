import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { createRenderer, defineComponent } from 'vue';
import { loadFont } from '@xcrong/docx-editor-core/utils';
import { useFontLifecycle } from './useFontLifecycle';

/**
 * Issue #197 — Vue parity for React's `onFontsLoaded` prop. The composable
 * subscribes to core's global font-load event and forwards it to the prop
 * read through a getter, so the subscription mounts once for the component's
 * lifetime (an inline parent callback must not re-subscribe per render).
 *
 * fontLoader is DOM-coupled (canvas probe + `document.fonts`), so the stub
 * below mirrors `packages/core/src/utils/fontLoader.test.ts`: a "renderable"
 * family resolves synchronously and announces itself in a microtask.
 */

let presentFamilies = new Set<string>();
let savedDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

function installDom() {
  (globalThis as unknown as { document: unknown }).document = {
    createElement(tag: string) {
      if (tag !== 'canvas') return { tagName: tag };
      let currentFont = '';
      return {
        getContext: () => ({
          textBaseline: '',
          get font() {
            return currentFont;
          },
          set font(value: string) {
            currentFont = value;
          },
          measureText: () => ({
            // canRenderFont compares a fallback probe against a probe naming
            // the family; only the named family widens the measurement.
            width: [...presentFamilies].some((f) => currentFont.includes(`"${f}"`)) ? 150 : 100,
          }),
        }),
      };
    },
    fonts: { load: async () => undefined, check: () => true },
  };
}

/** No-op host renderer: mount/unmount a component to get real lifecycle hooks. */
const { createApp } = createRenderer<Record<string, unknown>, Record<string, unknown>>({
  patchProp: () => {},
  insert: () => {},
  remove: () => {},
  createElement: (tag) => ({ tag }),
  createText: (text) => ({ text }),
  createComment: (text) => ({ text }),
  setText: () => {},
  setElementText: () => {},
  parentNode: () => null,
  nextSibling: () => null,
  querySelector: () => null,
  setScopeId: () => {},
  cloneNode: (node) => node,
  insertStaticContent: () => [{}, {}] as never,
});

/** Mount a component whose setup runs `useFontLifecycle`, returning its unmount. */
function mountLifecycle(onFontsLoaded: () => (() => void) | undefined): () => void {
  const app = createApp(
    defineComponent({
      setup() {
        // Vue setup(), not a React component — the `use*` name is the Vue
        // composable convention the React hook linter misreads.
        // eslint-disable-next-line react-hooks/rules-of-hooks
        useFontLifecycle(
          () => undefined,
          () => {},
          onFontsLoaded
        );
        return () => null;
      },
    })
  );
  app.mount({});
  return () => app.unmount();
}

/** A locally-renderable family: loadFont announces it without any fetch. */
async function announceLoaded(family: string): Promise<void> {
  presentFamilies.add(family);
  await loadFont(family);
  await Promise.resolve(); // flush the loader's notification microtask
}

beforeEach(() => {
  presentFamilies = new Set<string>();
  savedDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  installDom();
});

afterEach(() => {
  if (savedDocument) {
    Object.defineProperty(globalThis, 'document', savedDocument);
  } else {
    delete (globalThis as unknown as { document?: unknown }).document;
  }
});

describe('useFontLifecycle onFontsLoaded wiring (#197)', () => {
  test('forwards the core font-load event to the consumer callback', async () => {
    const callback = mock(() => {});
    const unmount = mountLifecycle(() => callback);

    await announceLoaded('EpTestVueFontsLoadedA');

    unmount();
    expect(callback).toHaveBeenCalledTimes(1);
  });

  test('reads the callback lazily, so a swapped prop is honored without re-subscribing', async () => {
    const first = mock(() => {});
    const second = mock(() => {});
    let current: (() => void) | undefined = first;
    const unmount = mountLifecycle(() => current);

    await announceLoaded('EpTestVueFontsLoadedB');
    current = second;
    await announceLoaded('EpTestVueFontsLoadedC');

    unmount();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  test('a missing callback prop is a no-op', async () => {
    const unmount = mountLifecycle(() => undefined);

    await expect(announceLoaded('EpTestVueFontsLoadedD')).resolves.toBeUndefined();

    unmount();
  });

  test('unmount unsubscribes from the core event', async () => {
    const callback = mock(() => {});
    const unmount = mountLifecycle(() => callback);

    await announceLoaded('EpTestVueFontsLoadedE');
    unmount();
    await announceLoaded('EpTestVueFontsLoadedF');

    expect(callback).toHaveBeenCalledTimes(1);
  });
});
