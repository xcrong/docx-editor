import { describe, expect, test } from 'bun:test';
import { h } from 'vue';
import { resolvePluginOverlays } from './pluginOverlaysSlot';

describe('resolvePluginOverlays', () => {
  test('renders nothing when the prop is absent', () => {
    expect(resolvePluginOverlays(undefined)).toBeNull();
    expect(resolvePluginOverlays(null)).toBeNull();
  });

  test('returns a ready VNode unchanged', () => {
    const node = h('div', { class: 'plugin-mark' }, 'mark');
    expect(resolvePluginOverlays(node)).toBe(node);
  });

  test('returns a VNode array unchanged', () => {
    const nodes = [h('div', 'a'), h('div', 'b')];
    expect(resolvePluginOverlays(nodes)).toBe(nodes);
  });

  test('returns a text child unchanged', () => {
    expect(resolvePluginOverlays('overlay')).toBe('overlay');
  });

  test('calls a thunk and returns its result', () => {
    const node = h('div', 'from thunk');
    expect(resolvePluginOverlays(() => node)).toBe(node);
  });

  test('a thunk returning nothing resolves to null', () => {
    expect(resolvePluginOverlays(() => null)).toBeNull();
  });

  test('a thunk is re-evaluated on every resolve', () => {
    let calls = 0;
    const resolve = () => {
      calls++;
      return h('div', `render ${calls}`);
    };
    resolvePluginOverlays(resolve);
    resolvePluginOverlays(resolve);
    expect(calls).toBe(2);
  });
});
