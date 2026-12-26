import { describe, test, expect } from 'bun:test';
import { h } from 'vue';
import { resolveLoadingIndicator } from './loadingSlot';

describe('resolveLoadingIndicator', () => {
  test('invokes a render-function indicator and returns its content', () => {
    const vnode = h('div', 'Parsing document');
    expect(resolveLoadingIndicator(() => vnode)).toBe(vnode);
  });

  test('passes plain VNodeChild content through untouched', () => {
    const vnode = h('span', 'Parsing document');
    expect(resolveLoadingIndicator(vnode)).toBe(vnode);
    expect(resolveLoadingIndicator('Loading...')).toBe('Loading...');
  });
});
