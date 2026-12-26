import { describe, expect, test } from 'bun:test';
import { ref } from 'vue';
import { useHostClipboardCallbacks } from './useHostClipboardCallbacks';

/**
 * Issue #196: the Vue `onCut` prop fires when the user cuts document content,
 * and is a no-op when the host didn't pass one. `onCopy` (#195) rides the same
 * generalized helper, so its semantics are guarded here too.
 */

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
    /** Simulate the bubbling event a user copy/cut produces. */
    fire(type: 'copy' | 'cut') {
      for (const handler of [...(listeners.get(type) ?? [])]) handler();
    },
    listenerCount(type: 'copy' | 'cut') {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe('useHostClipboardCallbacks (#196)', () => {
  test('fires onCut when a content container sees a cut event', () => {
    const hiddenPm = fakeContainer();
    const pages = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: { onCut: () => calls.push('cut') },
      containers: [ref(hiddenPm.el), ref(pages.el)],
    });

    // Both containers are covered: the hidden PM holds keyboard cuts, the
    // painted pages hold native selections.
    hiddenPm.fire('cut');
    pages.fire('cut');
    expect(calls).toEqual(['cut', 'cut']);
  });

  test('fires onCopy when a content container sees a copy event (#195)', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: { onCopy: () => calls.push('copy') },
      containers: [ref(container.el)],
    });

    container.fire('copy');
    expect(calls).toEqual(['copy']);
  });

  test('a cut event never fires onCopy, a copy event never fires onCut', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    useHostClipboardCallbacks({
      props: {
        onCopy: () => calls.push('copy'),
        onCut: () => calls.push('cut'),
      },
      containers: [ref(container.el)],
    });

    container.fire('cut');
    container.fire('copy');
    expect(calls).toEqual(['cut', 'copy']);
  });

  test('absent clipboard props are a silent no-op', () => {
    const container = fakeContainer();
    useHostClipboardCallbacks({ props: {}, containers: [ref(container.el)] });
    expect(() => {
      container.fire('cut');
      container.fire('copy');
    }).not.toThrow();
  });

  test('reads the prop at call time so a swapped callback is honored', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    const props: { onCut?: () => void } = { onCut: () => calls.push('first') };
    useHostClipboardCallbacks({ props, containers: [ref(container.el)] });

    container.fire('cut');
    props.onCut = () => calls.push('second');
    container.fire('cut');
    expect(calls).toEqual(['first', 'second']);
  });

  test('detaches the listeners when the container ref goes away', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    const containerRef = ref<HTMLElement | null>(container.el);
    useHostClipboardCallbacks({
      props: { onCopy: () => calls.push('copy'), onCut: () => calls.push('cut') },
      containers: [containerRef],
    });
    expect(container.listenerCount('cut')).toBe(1);
    expect(container.listenerCount('copy')).toBe(1);

    containerRef.value = null;
    expect(container.listenerCount('cut')).toBe(0);
    expect(container.listenerCount('copy')).toBe(0);
    container.fire('cut');
    container.fire('copy');
    expect(calls).toEqual([]);
  });
});
