import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';

/**
 * Focus-trap contract for `useDialogFocusTrap` / AIResponsePreview (#179):
 * focus moves into the dialog on open, Tab and Shift+Tab cycle inside it,
 * Escape asks the dialog to close, and focus returns to the trigger on close.
 *
 * `vue`'s runtime-dom binds `document` when the module is evaluated, so the
 * happy-dom globals are registered first and `vue` is imported dynamically.
 */
let vue: typeof import('vue');
let trap: typeof import('./useDialogFocusTrap');

beforeAll(async () => {
  GlobalRegistrator.register();
  vue = await import('vue');
  trap = await import('./useDialogFocusTrap');
});

afterAll(() => GlobalRegistrator.unregister());

beforeEach(() => {
  document.body.innerHTML = '';
});

function tabKey(shiftKey = false): KeyboardEvent {
  return new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
}

function mountDialog(open: { value: boolean }, onEscape?: () => void) {
  const rootEl = vue.ref<HTMLElement | null>(null);
  const App = vue.defineComponent({
    setup() {
      const { onKeydown } = trap.useDialogFocusTrap({
        root: rootEl,
        active: () => open.value,
        onEscape,
      });
      return () =>
        open.value
          ? vue.h(
              'div',
              {
                ref: rootEl,
                role: 'dialog',
                'aria-modal': 'true',
                tabindex: -1,
                onKeydown,
              },
              [
                vue.h('button', { id: 'first' }, 'first'),
                vue.h('button', { id: 'second' }, 'second'),
              ]
            )
          : null;
    },
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const app = vue.createApp(App);
  app.mount(container);
  return { app };
}

/** Two ticks: the component render job, then its post-flush watcher. */
async function settle(): Promise<void> {
  await vue.nextTick();
  await vue.nextTick();
}

describe('getFocusableElements', () => {
  test('lists tabbable controls in DOM order, skipping disabled, hidden and tabindex=-1', () => {
    document.body.innerHTML = `
      <div id="root" tabindex="-1">
        <button id="a">A</button>
        <button id="b" disabled>B</button>
        <input id="c" type="hidden" />
        <input id="d" />
        <textarea id="e"></textarea>
        <div id="f" tabindex="-1"></div>
        <button id="g" hidden>G</button>
        <a id="h" href="#x">H</a>
      </div>`;
    const root = document.getElementById('root') as HTMLElement;
    expect(trap.getFocusableElements(root).map((el) => el.id)).toEqual(['a', 'd', 'e', 'h']);
  });
});

describe('trapTabKey', () => {
  test('cycles forward and backward, wrapping at both ends', () => {
    document.body.innerHTML = `
      <div id="root" tabindex="-1">
        <button id="a">A</button>
        <button id="b">B</button>
        <button id="c">C</button>
      </div>`;
    const root = document.getElementById('root') as HTMLElement;
    const a = document.getElementById('a') as HTMLElement;
    const b = document.getElementById('b') as HTMLElement;
    const c = document.getElementById('c') as HTMLElement;

    c.focus();
    const forward = tabKey();
    trap.trapTabKey(root, forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(a);

    a.focus();
    trap.trapTabKey(root, tabKey(true));
    expect(document.activeElement).toBe(c);

    b.focus();
    trap.trapTabKey(root, tabKey(true));
    expect(document.activeElement).toBe(a);
  });

  test('re-enters the cycle from the dialog root (focus on a tabindex=-1 node)', () => {
    document.body.innerHTML = `
      <div id="root" tabindex="-1">
        <button id="a">A</button>
        <button id="b">B</button>
      </div>`;
    const root = document.getElementById('root') as HTMLElement;
    const a = document.getElementById('a') as HTMLElement;
    const b = document.getElementById('b') as HTMLElement;

    root.focus();
    trap.trapTabKey(root, tabKey());
    expect(document.activeElement).toBe(a);

    root.focus();
    trap.trapTabKey(root, tabKey(true));
    expect(document.activeElement).toBe(b);
  });

  test('keeps focus on the root when the dialog has no controls', () => {
    document.body.innerHTML = '<div id="root" tabindex="-1"></div>';
    const root = document.getElementById('root') as HTMLElement;
    root.focus();

    const event = tabKey();
    trap.trapTabKey(root, event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(root);
  });

  test('ignores non-Tab keys', () => {
    document.body.innerHTML = `
      <div id="root" tabindex="-1"><button id="a">A</button></div>`;
    const root = document.getElementById('root') as HTMLElement;
    const a = document.getElementById('a') as HTMLElement;
    a.focus();

    const event = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    trap.trapTabKey(root, event);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(a);
  });
});

describe('useDialogFocusTrap', () => {
  test('focuses the first control on open and restores the trigger on unmount', async () => {
    document.body.innerHTML = '<button id="trigger">trigger</button>';
    const trigger = document.getElementById('trigger') as HTMLElement;
    trigger.focus();

    const open = vue.ref(true);
    const { app } = mountDialog(open);
    await settle();
    expect(document.activeElement?.id).toBe('first');

    app.unmount();
    expect(document.activeElement).toBe(trigger);
  });

  test('focuses on the open transition and restores on close transition', async () => {
    document.body.innerHTML = '<button id="trigger">trigger</button>';
    const trigger = document.getElementById('trigger') as HTMLElement;
    trigger.focus();

    const open = vue.ref(false);
    const { app } = mountDialog(open);
    await settle();
    expect(document.activeElement).toBe(trigger);

    open.value = true;
    await settle();
    expect(document.activeElement?.id).toBe('first');

    open.value = false;
    await settle();
    expect(document.activeElement).toBe(trigger);
    app.unmount();
  });

  test('Tab cycles inside the dialog; Escape closes and does not reach document', async () => {
    document.body.innerHTML = '<button id="trigger">trigger</button>';
    const trigger = document.getElementById('trigger') as HTMLElement;
    trigger.focus();

    const onEscape = mock(() => {});
    const open = vue.ref(true);
    const { app } = mountDialog(open, onEscape);
    await settle();

    const first = document.getElementById('first') as HTMLElement;
    const second = document.getElementById('second') as HTMLElement;
    expect(document.activeElement).toBe(first);

    first.dispatchEvent(tabKey());
    expect(document.activeElement).toBe(second);
    second.dispatchEvent(tabKey());
    expect(document.activeElement).toBe(first);
    first.dispatchEvent(tabKey(true));
    expect(document.activeElement).toBe(second);

    const onDocumentKeydown = mock(() => {});
    document.addEventListener('keydown', onDocumentKeydown);
    second.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    );
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onDocumentKeydown).not.toHaveBeenCalled();
    document.removeEventListener('keydown', onDocumentKeydown);

    app.unmount();
  });

  test('falls back to the dialog root when it renders no focusable control', async () => {
    document.body.innerHTML = '<button id="trigger">trigger</button>';
    const trigger = document.getElementById('trigger') as HTMLElement;
    trigger.focus();

    const rootEl = vue.ref<HTMLElement | null>(null);
    const App = vue.defineComponent({
      setup() {
        const { onKeydown } = trap.useDialogFocusTrap({
          root: rootEl,
          active: () => true,
        });
        return () =>
          vue.h('div', { ref: rootEl, role: 'dialog', tabindex: -1, onKeydown }, 'Loading…');
      },
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const app = vue.createApp(App);
    app.mount(container);
    await settle();

    expect(document.activeElement).toBe(rootEl.value);
    app.unmount();
    expect(document.activeElement).toBe(trigger);
  });
});
