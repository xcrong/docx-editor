import { describe, test, expect } from 'bun:test';
import type { RenderedDomContext } from '@xcrong/docx-editor-core/plugin-api';
import { domContextAnchorY } from './domContextAnchor';

/** Minimal RenderedDomContext stub — only the pieces the helper reads. */
function context(options: {
  zoom: number;
  rects: Array<{ x: number; y: number; width: number; height: number }>;
}): RenderedDomContext {
  return {
    pagesContainer: null as unknown as HTMLElement,
    zoom: options.zoom,
    getCoordinatesForPosition: () => null,
    findElementsForRange: () => [],
    getRectsForRange: () => options.rects,
    getContainerOffset: () => ({ x: 0, y: 0 }),
  };
}

describe('domContextAnchorY — pluginRenderedDomContext anchor fallback', () => {
  test('null/undefined context resolves nothing', () => {
    expect(domContextAnchorY(null, 12, 40)).toBeNull();
    expect(domContextAnchorY(undefined, 12, 40)).toBeNull();
  });

  test('unpainted position resolves nothing', () => {
    expect(domContextAnchorY(context({ zoom: 1, rects: [] }), 12, 40)).toBeNull();
  });

  test('scales the de-zoomed rect back to post-zoom and adds the scroll offset', () => {
    // getRectsForRange reports container-relative Y divided by the context's
    // zoom; cards are positioned post-zoom inside a scroll-adjusted space.
    const ctx = context({ zoom: 2, rects: [{ x: 0, y: 100, width: 10, height: 18 }] });
    expect(domContextAnchorY(ctx, 12, 40)).toBe(240);
  });

  test('zoom 1 returns the rect Y plus the scroll offset', () => {
    const ctx = context({ zoom: 1, rects: [{ x: 0, y: 100, width: 10, height: 18 }] });
    expect(domContextAnchorY(ctx, 12, 0)).toBe(100);
  });
});
