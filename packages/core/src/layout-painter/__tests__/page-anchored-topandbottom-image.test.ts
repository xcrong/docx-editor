import { describe, expect, test } from 'bun:test';
import {
  floatingImageWrapsText,
  isFloatingImageRun,
  isPageAnchoredTopAndBottomImage,
} from '../floatingImageFlow';
import type { ImageRun } from '../../layout-engine/types';

function image(over: Partial<ImageRun>): ImageRun {
  return {
    kind: 'image',
    src: 'x',
    width: 600,
    height: 100,
    displayMode: 'block',
    wrapType: 'topAndBottom',
    position: {
      horizontal: { relativeTo: 'column', align: 'center' },
      vertical: { relativeTo: 'page', posOffset: 0 },
    },
    ...over,
  } as unknown as ImageRun;
}

describe('isPageAnchoredTopAndBottomImage', () => {
  test('page- and margin-anchored topAndBottom images are positioned floats', () => {
    for (const relativeTo of ['page', 'margin', 'topMargin', 'bottomMargin']) {
      const run = image({
        position: {
          horizontal: { relativeTo: 'column', align: 'center' },
          vertical: { relativeTo, posOffset: 0 },
        },
      });
      expect(isPageAnchoredTopAndBottomImage(run)).toBe(true);
      // Painted at its resolved anchor (floating layer), reserving a band.
      expect(isFloatingImageRun(run)).toBe(true);
      // …and never wraps text beside it.
      expect(floatingImageWrapsText(run)).toBe(false);
    }
  });

  test('a paragraph-relative topAndBottom image keeps the in-flow block layout', () => {
    const run = image({
      position: {
        horizontal: { relativeTo: 'column', align: 'center' },
        vertical: { relativeTo: 'paragraph', align: 'top' },
      },
    });
    expect(isPageAnchoredTopAndBottomImage(run)).toBe(false);
    expect(isFloatingImageRun(run)).toBe(false);
  });

  test('other wrap types are unaffected', () => {
    const square = image({
      wrapType: 'square',
      displayMode: 'float',
      position: {
        horizontal: { relativeTo: 'column', align: 'left' },
        vertical: { relativeTo: 'page', align: 'top' },
      },
    });
    expect(isPageAnchoredTopAndBottomImage(square)).toBe(false);
    expect(isFloatingImageRun(square)).toBe(true);
    expect(floatingImageWrapsText(square)).toBe(true);

    const behind = image({
      wrapType: 'behind',
      displayMode: 'float',
      position: {
        horizontal: { relativeTo: 'column', align: 'left' },
        vertical: { relativeTo: 'page', align: 'top' },
      },
    });
    expect(isPageAnchoredTopAndBottomImage(behind)).toBe(false);
    expect(isFloatingImageRun(behind)).toBe(true);
    expect(floatingImageWrapsText(behind)).toBe(false);

    const inline = image({ wrapType: 'inline', displayMode: 'inline', position: undefined });
    expect(isPageAnchoredTopAndBottomImage(inline)).toBe(false);
    expect(isFloatingImageRun(inline)).toBe(false);
  });
});
