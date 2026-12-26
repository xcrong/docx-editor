import { afterEach, describe, expect, test } from 'bun:test';
import { useClipboard, type ClipboardSelection } from './useClipboard';

/**
 * Guards the composable-level `onCopy(selection)` callback that #195 left
 * untouched: adding the `onCopy?: () => void` editor prop must not change the
 * `useClipboard` hook surface.
 */

interface TestGlobals {
  ClipboardItem?: unknown;
  navigator: Navigator;
}
const testGlobals = globalThis as unknown as TestGlobals;
const originalNavigator = testGlobals.navigator;
const originalClipboardItem = testGlobals.ClipboardItem;

afterEach(() => {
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

// The async write path avoids the execCommand fallback, so no DOM is needed.
function stubClipboardWrite() {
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
}

function selection(text = 'hello'): ClipboardSelection {
  return {
    text,
    runs: [{ type: 'run', content: [{ type: 'text', text }] }],
    startParagraphIndex: 0,
    startRunIndex: 0,
    startOffset: 0,
    endParagraphIndex: 0,
    endRunIndex: 0,
    endOffset: text.length,
    isMultiParagraph: false,
  };
}

describe('useClipboard onCopy(selection) callback', () => {
  test('fires with the copied selection after a successful copy', async () => {
    stubClipboardWrite();
    const seen: ClipboardSelection[] = [];
    const { copy } = useClipboard({ onCopy: (sel) => seen.push(sel) });

    const sel = selection();
    expect(await copy(sel)).toBe(true);
    expect(seen).toEqual([sel]);
  });

  test('copy succeeds with no callback provided', async () => {
    stubClipboardWrite();
    const { copy } = useClipboard();
    expect(await copy(selection())).toBe(true);
  });
});
