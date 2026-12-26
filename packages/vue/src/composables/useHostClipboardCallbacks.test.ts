import { describe, expect, test } from 'bun:test';
import { ref } from 'vue';
import { useHostClipboardCallbacks } from './useHostClipboardCallbacks';

/**
 * Issue #198: the Vue `onPaste` prop fires when the user pastes document
 * content, and is a no-op when the host didn't pass one. `onCopy` (#195) and
 * `onCut` (#196) ride the same generalized helper, so their semantics are
 * guarded here too.
 */

type ClipboardEventName = 'copy' | 'cut' | 'paste';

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
    /** Simulate the bubbling event a user copy/cut/paste produces. */
    fire(type: ClipboardEventName) {
      for (const handler of [...(listeners.get(type) ?? [])]) handler();
    },
    listenerCount(type: ClipboardEventName) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe('useHostClipboardCallbacks (#198)', () => {
  test('fires onPaste when a content container sees a paste event', () => {
    const hiddenPm = fakeContainer();
    const pages = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: { onPaste: () => calls.push('paste') },
      containers: [ref(hiddenPm.el), ref(pages.el)],
    });

    // Both containers are covered: the hidden PM holds the keyboard paste, the
    // painted pages hold a paste into a focused selection.
    hiddenPm.fire('paste');
    pages.fire('paste');
    expect(calls).toEqual(['paste', 'paste']);
  });

  test('fires onCopy on a copy event and onCut on a cut event (#195, #196)', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: { onCopy: () => calls.push('copy'), onCut: () => calls.push('cut') },
      containers: [ref(container.el)],
    });

    container.fire('copy');
    container.fire('cut');
    expect(calls).toEqual(['copy', 'cut']);
  });

  test('a paste event never fires onCopy or onCut, nor a copy/cut fire onPaste', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: {
        onCopy: () => calls.push('copy'),
        onCut: () => calls.push('cut'),
        onPaste: () => calls.push('paste'),
      },
      containers: [ref(container.el)],
    });

    container.fire('paste');
    container.fire('cut');
    container.fire('copy');
    expect(calls).toEqual(['paste', 'cut', 'copy']);
  });

  test('absent clipboard props are a silent no-op', () => {
    const container = fakeContainer();
    useHostClipboardCallbacks({ props: {}, containers: [ref(container.el)] });
    expect(() => {
      container.fire('paste');
      container.fire('cut');
      container.fire('copy');
    }).not.toThrow();
  });

  test('reads the prop at call time so a swapped callback is honored', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    const props: { onPaste?: () => void } = { onPaste: () => calls.push('first') };
    useHostClipboardCallbacks({ props, containers: [ref(container.el)] });

    container.fire('paste');
    props.onPaste = () => calls.push('second');
    container.fire('paste');
    expect(calls).toEqual(['first', 'second']);
  });

  test('detaches the listeners when the container ref goes away', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    const containerRef = ref<HTMLElement | null>(container.el);
    useHostClipboardCallbacks({
      props: { onPaste: () => calls.push('paste') },
      containers: [containerRef],
    });
    expect(container.listenerCount('paste')).toBe(1);

    containerRef.value = null;
    expect(container.listenerCount('paste')).toBe(0);
    container.fire('paste');
    expect(calls).toEqual([]);
  });
});
