/**
 * Fires the host-facing clipboard props (`onCopy` / `onCut` / `onPaste`) when
 * the user copies, cuts, or pastes document content.
 *
 * The listeners sit on the editor's content containers (the hidden ProseMirror
 * host and the painted pages) rather than the component root, so clipboard
 * events from chrome inputs — dialogs, the rename field — never fire them.
 * `copy`, `cut` and `paste` bubble, which covers the hidden view's keyboard ops
 * and the context menu's `execCommand('copy' | 'cut')`. Image copy/cut writes
 * through `navigator.clipboard.write` and fires no DOM event at all, and the
 * context menu's paste reads through `navigator.clipboard.read` — its image and
 * plain-text branches insert via a transaction, so those branches call the prop
 * directly while its rich-HTML branch re-dispatches a synthetic bubbling
 * `paste` event that arrives here instead (never both, #198).
 *
 * The callbacks are read off `props` at call time so a swapped callback is
 * honored (#720 pattern). Header/footer clipboard ops go through the off-screen
 * HF host that the engine appends to `<body>`, outside these containers.
 * (#195, #196, #198)
 */

import { watch, type Ref } from 'vue';

/**
 * Only the clipboard callbacks are needed; declaring them structurally keeps
 * the helper independent of the adapter's full prop interface.
 */
export interface HostClipboardProps {
  onCopy?: () => void;
  onCut?: () => void;
  onPaste?: () => void;
}

/** DOM clipboard event → the host prop it reports. */
const CLIPBOARD_EVENTS = [
  ['copy', 'onCopy'],
  ['cut', 'onCut'],
  ['paste', 'onPaste'],
] as const;

export interface UseHostClipboardCallbacksOptions {
  props: HostClipboardProps;
  /** Containers whose clipboard events count as document-content edits. */
  containers: ReadonlyArray<Ref<HTMLElement | null>>;
}

export function useHostClipboardCallbacks({
  props,
  containers,
}: UseHostClipboardCallbacksOptions): void {
  for (const container of containers) {
    watch(
      container,
      (el, _prev, onCleanup) => {
        if (!el) return;
        const attached = CLIPBOARD_EVENTS.map(([event, prop]) => {
          const handler = () => props[prop]?.();
          el.addEventListener(event, handler);
          return [event, handler] as const;
        });
        onCleanup(() => {
          for (const [event, handler] of attached) el.removeEventListener(event, handler);
        });
      },
      { immediate: true, flush: 'sync' }
    );
  }
}
