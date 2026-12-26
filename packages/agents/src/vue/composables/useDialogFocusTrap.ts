/**
 * Modal-dialog focus management for the Vue agent UI.
 *
 * A dialog opened over the editor has to be usable without a mouse: focus
 * moves in when it opens, Tab cycles inside it instead of wandering onto the
 * hidden ProseMirror behind it, Escape closes it, and focus goes back to
 * whatever held it before the dialog opened.
 *
 * The DOM mechanics (`getFocusableElements`, `trapTabKey`) are plain functions
 * so they stay unit-testable without compiling an SFC.
 */
import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'audio[controls]',
  'video[controls]',
  'iframe',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Tabbable descendants of `root`, in DOM order. */
export function getFocusableElements(root: HTMLElement | null | undefined): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      el.getAttribute('tabindex') !== '-1' &&
      el.getAttribute('aria-hidden') !== 'true' &&
      !el.closest('[hidden]')
  );
}

export interface TabKeyEvent {
  key: string;
  shiftKey: boolean;
  preventDefault(): void;
}

/**
 * Keep Tab / Shift+Tab cycling inside `root`. Focus is moved explicitly rather
 * than trusting the browser's tab order — tabbables outside the dialog (the
 * editor pages, the toolbar) sit next to it in DOM order.
 */
export function trapTabKey(root: HTMLElement | null | undefined, event: TabKeyEvent): void {
  if (event.key !== 'Tab' || !root) return;
  event.preventDefault();
  const focusable = getFocusableElements(root);
  if (focusable.length === 0) return;

  const active = root.ownerDocument.activeElement as HTMLElement | null;
  const current = active ? focusable.indexOf(active) : -1;
  const next =
    current === -1
      ? event.shiftKey
        ? focusable.length - 1
        : 0
      : (current + (event.shiftKey ? -1 : 1) + focusable.length) % focusable.length;
  focusable[next].focus();
}

export interface UseDialogFocusTrapOptions {
  /** The dialog root element, as a template ref. */
  root: Ref<HTMLElement | null>;
  /** Whether the dialog is open. Focus moves in on true, restores on false. */
  active: () => boolean;
  /** Escape handler — the dialog's close action. */
  onEscape?: () => void;
  /** Initial focus target; defaults to the first focusable control, then the root. */
  initialFocus?: () => HTMLElement | null;
}

export interface UseDialogFocusTrapReturn {
  /** Bind to the dialog root: `<div … @keydown="onKeydown">`. */
  onKeydown: (event: KeyboardEvent) => void;
  /** Move focus to the initial target now (e.g. after entering an edit mode). */
  focusInitial: () => void;
  /** Give focus back to the element that had it before the dialog opened. */
  restoreFocus: () => void;
}

export function useDialogFocusTrap(options: UseDialogFocusTrapOptions): UseDialogFocusTrapReturn {
  let restoreTarget: HTMLElement | null = null;

  function focusInitial(): void {
    const root = options.root.value;
    if (!root) return;
    const target = options.initialFocus?.() ?? getFocusableElements(root)[0] ?? root;
    target.focus();
  }

  function restoreFocus(): void {
    const target = restoreTarget;
    restoreTarget = null;
    if (target && target.isConnected) target.focus();
  }

  function enter(): void {
    const root = options.root.value;
    if (!root) return;
    const previous = root.ownerDocument.activeElement as HTMLElement | null;
    restoreTarget = previous && typeof previous.focus === 'function' ? previous : null;
    focusInitial();
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      // Keep Escape away from the hidden ProseMirror keymap behind the dialog.
      event.stopPropagation();
      options.onEscape?.();
      return;
    }
    trapTabKey(options.root.value, event);
  }

  // The dialog body is `v-if`-rendered, so the component can mount closed —
  // the ref only exists once the root is in the DOM.
  onMounted(() => {
    if (options.active()) enter();
  });

  watch(
    options.active,
    (open) => {
      if (open) enter();
      else restoreFocus();
    },
    { flush: 'post' }
  );

  onBeforeUnmount(restoreFocus);

  return { onKeydown, focusInitial, restoreFocus };
}
