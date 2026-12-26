import { describe, test, expect } from 'bun:test';
import { h } from 'vue';
import { resolvePlaceholder } from './placeholderSlot';

describe('resolvePlaceholder', () => {
  test('invokes a render-function placeholder and returns its content', () => {
    const vnode = h('div', 'Drop a .docx here');
    expect(resolvePlaceholder(() => vnode)).toBe(vnode);
  });

  test('passes plain VNodeChild content through untouched', () => {
    const vnode = h('span', 'Drop a .docx here');
    expect(resolvePlaceholder(vnode)).toBe(vnode);
    expect(resolvePlaceholder('No document loaded')).toBe('No document loaded');
  });
});
