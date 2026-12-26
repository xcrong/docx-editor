import { describe, expect, test } from 'bun:test';
import { ref } from 'vue';
import { useHostCopyCallback } from './useHostCopyCallback';

/**
 * Issue #195: the Vue `onCopy` prop fires when the user copies document
 * content, and is a no-op when the host didn't pass one.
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
    /** Simulate the bubbling `copy` event a user copy produces. */
    fireCopy() {
      for (const handler of [...(listeners.get('copy') ?? [])]) handler();
    },
    copyListenerCount() {
      return listeners.get('copy')?.size ?? 0;
    },
  };
}

describe('useHostCopyCallback (#195)', () => {
  test('fires onCopy when a content container sees a copy event', () => {
    const hiddenPm = fakeContainer();
    const pages = fakeContainer();
    const calls: string[] = [];
    useHostCopyCallback({
      props: { onCopy: () => calls.push('copy') },
      containers: [ref(hiddenPm.el), ref(pages.el)],
    });

    // Both containers are covered: the hidden PM holds keyboard copies, the
    // painted pages hold native selections.
    hiddenPm.fireCopy();
    pages.fireCopy();
    expect(calls).toEqual(['copy', 'copy']);
  });

  test('absent onCopy prop is a silent no-op', () => {
    const container = fakeContainer();
    useHostCopyCallback({ props: {}, containers: [ref(container.el)] });
    expect(() => container.fireCopy()).not.toThrow();
  });

  test('reads the prop at call time so a swapped callback is honored', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    const props: { onCopy?: () => void } = { onCopy: () => calls.push('first') };
    useHostCopyCallback({ props, containers: [ref(container.el)] });

    container.fireCopy();
    props.onCopy = () => calls.push('second');
    container.fireCopy();
    expect(calls).toEqual(['first', 'second']);
  });

  test('detaches the listener when the container ref goes away', () => {
    const container = fakeContainer();
    const calls: string[] = [];
    const containerRef = ref<HTMLElement | null>(container.el);
    useHostCopyCallback({
      props: { onCopy: () => calls.push('copy') },
      containers: [containerRef],
    });
    expect(container.copyListenerCount()).toBe(1);

    containerRef.value = null;
    expect(container.copyListenerCount()).toBe(0);
    container.fireCopy();
    expect(calls).toEqual([]);
  });
});
