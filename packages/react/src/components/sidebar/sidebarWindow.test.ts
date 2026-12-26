import { describe, expect, test } from 'bun:test';
import {
  computeVisibleSidebarIds,
  SIDEBAR_WINDOW_MIN_ITEMS,
  type SidebarWindowEntry,
} from './sidebarWindow';

/**
 * Windowing predicate for the unified sidebar (#180): only cards near the
 * scroll viewport are mounted, while the expanded/focused card is always kept.
 */
describe('computeVisibleSidebarIds', () => {
  // Viewport 1000..1600, overscan one viewport height (600) → window 400..2200.
  // `minItems: 0` exercises the geometry regardless of list size; the
  // threshold itself is covered by its own test below.
  const params = { scrollTop: 1000, clientHeight: 600, overscan: 600, minItems: 0 };

  const entries: SidebarWindowEntry[] = [
    { id: 'far-above', y: 100, height: 80 },
    { id: 'above-but-inside-overscan', y: 350, height: 80 },
    { id: 'spilling-into-window', y: 300, height: 200 },
    { id: 'visible', y: 1200, height: 80 },
    { id: 'bottom-edge', y: 2200, height: 80 },
    { id: 'far-below', y: 2201, height: 80 },
    { id: 'way-below', y: 5000, height: 80 },
  ];

  test('only items overlapping the viewport + overscan are returned', () => {
    const ids = computeVisibleSidebarIds(entries, params);
    expect(ids).not.toBeNull();
    expect([...ids!].sort()).toEqual(
      ['above-but-inside-overscan', 'bottom-edge', 'spilling-into-window', 'visible'].sort()
    );
  });

  test('a card whose bottom edge reaches the window is kept even if its top is above', () => {
    const ids = computeVisibleSidebarIds([{ id: 'partial', y: 300, height: 200 }], params);
    expect(ids!.has('partial')).toBe(true);
  });

  test('keepIds are always rendered, even far outside the window', () => {
    const ids = computeVisibleSidebarIds(entries, {
      ...params,
      keepIds: ['far-above', 'way-below'],
    });
    // Expanded card (far-above) and focused card (way-below) survive.
    expect(ids!.has('far-above')).toBe(true);
    expect(ids!.has('way-below')).toBe(true);
    expect(ids!.has('far-below')).toBe(false);
  });

  test('a kept id that is not in the entries is still rendered', () => {
    const ids = computeVisibleSidebarIds([], { ...params, keepIds: ['pending-card'] });
    expect([...ids!]).toEqual(['pending-card']);
  });

  test('unknown viewport (clientHeight <= 0) disables windowing', () => {
    expect(computeVisibleSidebarIds(entries, { ...params, clientHeight: 0 })).toBeNull();
    expect(computeVisibleSidebarIds(entries, { ...params, clientHeight: -1 })).toBeNull();
  });

  test('overscan 0 windows to the exact viewport', () => {
    const ids = computeVisibleSidebarIds(entries, { ...params, overscan: 0 });
    // Everything outside 1000..1600 drops out — including the cards that
    // only survived because of the overscan.
    expect([...ids!]).toEqual(['visible']);
  });

  test('short lists are mounted in full — windowing only pays off past the threshold', () => {
    // 7 entries < SIDEBAR_WINDOW_MIN_ITEMS: nothing is dropped.
    expect(computeVisibleSidebarIds(entries, { ...params, minItems: undefined })).toBeNull();

    const long: SidebarWindowEntry[] = Array.from({ length: SIDEBAR_WINDOW_MIN_ITEMS }, (_, i) => ({
      id: `c${i}`,
      y: i * 100,
      height: 80,
    }));
    const windowed = computeVisibleSidebarIds(long, { ...params, minItems: undefined });
    expect(windowed).not.toBeNull();
    expect(windowed!.size).toBeLessThan(long.length);
  });

  test('empty viewport at the top of the document still renders the first cards', () => {
    const ids = computeVisibleSidebarIds(
      [
        { id: 'first', y: 0, height: 80 },
        { id: 'second', y: 84, height: 80 },
        { id: 'doc-end', y: 4000, height: 80 },
      ],
      { scrollTop: 0, clientHeight: 600, overscan: 600, minItems: 0 }
    );
    expect(ids!.has('first')).toBe(true);
    expect(ids!.has('second')).toBe(true);
    expect(ids!.has('doc-end')).toBe(false);
  });
});
