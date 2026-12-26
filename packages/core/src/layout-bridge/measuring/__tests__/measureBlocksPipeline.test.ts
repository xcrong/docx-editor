import { describe, expect, test } from 'bun:test';
import { measureBlocksWithFloats } from '../measureBlocksPipeline';
import { findClearLineY, type FloatingImageZone } from '../floatingZones';
import {
  resolveAnchoredObjectVerticalTop,
  type PageGeometry,
} from '../../../layout-painter/anchoredObjectPosition';
import { pixelsToEmu } from '../../../utils/units';
import type {
  FlowBlock,
  ImageRun,
  Measure,
  ParagraphBlock,
  TextBoxBlock,
} from '../../../layout-engine';

// A page-relative topAndBottom banner pinned to the top of the page. Its anchor
// (the textBox block) sits AFTER the first paragraph, but Word reserves the band
// from the top of the page — so the band must reach the preceding block.
function makeBlocks(): FlowBlock[] {
  const para = (id: string): ParagraphBlock =>
    ({
      kind: 'paragraph',
      id,
      pmStart: 0,
      pmEnd: 0,
      runs: [],
      paragraphProperties: {},
    }) as unknown as ParagraphBlock;
  const banner: TextBoxBlock = {
    kind: 'textBox',
    id: 'banner',
    pmStart: 0,
    pmEnd: 0,
    width: 600,
    height: 100,
    displayMode: 'block',
    wrapType: 'topAndBottom',
    position: {
      vertical: { relativeTo: 'page', posOffset: 0 },
      horizontal: { relativeTo: 'column', posOffset: 0 },
    },
    content: [],
  } as unknown as TextBoxBlock;
  return [para('p0'), banner, para('p1')];
}

describe('measureBlocksWithFloats — wrapText directions', () => {
  function paraWithImage(
    id: string,
    opts: {
      wrapText?: 'bothSides' | 'left' | 'right' | 'largest';
      align?: string;
      width?: number;
    } = {}
  ): ParagraphBlock {
    return {
      kind: 'paragraph',
      id,
      pmStart: 0,
      pmEnd: 0,
      runs: [
        {
          kind: 'image',
          src: 'x',
          width: opts.width ?? 100,
          height: 80,
          wrapType: 'square',
          wrapText: opts.wrapText,
          displayMode: 'float',
          cssFloat: undefined,
          position: {
            horizontal: opts.align ? { align: opts.align } : undefined,
            vertical: { relativeTo: 'paragraph' },
          },
        },
      ],
    } as unknown as ParagraphBlock;
  }

  function collectZones(blocks: FlowBlock[]): Array<FloatingImageZone[] | undefined> {
    const seen: Array<FloatingImageZone[] | undefined> = [];
    const measureBlock = (_block: FlowBlock, _w: number, zones?: FloatingImageZone[]): Measure => {
      seen.push(zones);
      return { kind: 'paragraph', lines: [], totalHeight: 20 } as Measure;
    };
    measureBlocksWithFloats(blocks, 500, measureBlock);
    return seen;
  }

  test('wrapText=left on a right image reserves the right side', () => {
    const seen = collectZones([paraWithImage('p0', { wrapText: 'left', align: 'right' })]);
    const zones = seen[0];
    expect(zones).toHaveLength(1);
    expect(zones?.[0].leftMargin).toBe(0);
    expect(zones?.[0].rightMargin).toBeGreaterThan(0);
  });

  test('wrapText=right on a left image reserves the left side', () => {
    const seen = collectZones([paraWithImage('p0', { wrapText: 'right', align: 'left' })]);
    const zones = seen[0];
    expect(zones).toHaveLength(1);
    expect(zones?.[0].leftMargin).toBeGreaterThan(0);
    expect(zones?.[0].rightMargin).toBe(0);
  });

  test('centered bothSides image splits into two segments', () => {
    const seen = collectZones([
      paraWithImage('p0', { wrapText: 'bothSides', align: 'center', width: 100 }),
    ]);
    const zones = seen[0];
    expect(zones).toHaveLength(1);
    expect(zones?.[0].segments).toHaveLength(2);
    expect(zones?.[0].leftMargin).toBe(0);
    expect(zones?.[0].rightMargin).toBe(0);
  });

  test('largest keeps a single side instead of splitting', () => {
    const seen = collectZones([
      paraWithImage('p0', { wrapText: 'largest', align: 'center', width: 100 }),
    ]);
    const zones = seen[0];
    expect(zones).toHaveLength(1);
    expect(zones?.[0].segments).toBeUndefined();
    expect((zones?.[0].leftMargin ?? 0) + (zones?.[0].rightMargin ?? 0)).toBeGreaterThan(0);
  });
});

describe('measureBlocksWithFloats — topAndBottom page-pinned band', () => {
  test('reserves a full-width band that reaches the block before the anchor', () => {
    const seen: Array<FloatingImageZone[] | undefined> = [];
    const measureBlock = (block: FlowBlock, _w: number, zones?: FloatingImageZone[]): Measure => {
      seen.push(zones);
      if (block.kind === 'textBox') {
        return { kind: 'textBox', width: 600, height: 100, innerMeasures: [] } as Measure;
      }
      return { kind: 'paragraph', lines: [], totalHeight: 20 } as Measure;
    };

    // marginTop=50: a page-relative posOffset=0 banner sits at content Y -50,
    // so its band intrudes into content as [0, height - marginTop] = [0, 50].
    measureBlocksWithFloats(makeBlocks(), 600, measureBlock, {
      pageWidth: 700,
      pageHeight: 900,
      marginLeft: 50,
      marginTop: 50,
      contentWidth: 600,
      contentHeight: 800,
    });

    // Block 0 (the paragraph BEFORE the banner's anchor) must see the band.
    const block0Zones = seen[0];
    expect(block0Zones).toBeDefined();
    expect(block0Zones).toHaveLength(1);
    expect(block0Zones?.[0].fullWidthBlock).toBe(true);
    expect(block0Zones?.[0].topY).toBe(0);
    expect(block0Zones?.[0].bottomY).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// topAndBottom *images* pinned to the page/margin (wp:anchor + wrapTopAndBottom)
// ---------------------------------------------------------------------------

const GEOMETRY: PageGeometry = {
  pageWidth: 700,
  pageHeight: 900,
  marginLeft: 50,
  marginTop: 50,
  contentWidth: 600,
  contentHeight: 800,
};

function emptyPara(id: string): ParagraphBlock {
  return {
    kind: 'paragraph',
    id,
    pmStart: 0,
    pmEnd: 0,
    runs: [],
    paragraphProperties: {},
  } as unknown as ParagraphBlock;
}

/** A paragraph whose only content is one anchored image run. */
function paraWithImage(id: string, image: Partial<ImageRun>): ParagraphBlock {
  return {
    kind: 'paragraph',
    id,
    pmStart: 0,
    pmEnd: 0,
    runs: [
      {
        kind: 'image',
        src: 'x',
        width: 600,
        height: 100,
        wrapType: 'topAndBottom',
        displayMode: 'block',
        position: {
          horizontal: { relativeTo: 'column', align: 'center' },
          vertical: { relativeTo: 'page', posOffset: 0 },
        },
        ...image,
      },
    ],
    paragraphProperties: {},
  } as unknown as ParagraphBlock;
}

function collectZonesByBlock(
  blocks: FlowBlock[],
  geometry: PageGeometry = GEOMETRY
): Array<FloatingImageZone[] | undefined> {
  const seen: Array<FloatingImageZone[] | undefined> = [];
  const measureBlock = (block: FlowBlock, _w: number, zones?: FloatingImageZone[]): Measure => {
    seen.push(zones);
    if (block.kind === 'textBox') {
      return { kind: 'textBox', width: 600, height: 100, innerMeasures: [] } as Measure;
    }
    return { kind: 'paragraph', lines: [], totalHeight: 20 } as Measure;
  };
  measureBlocksWithFloats(blocks, geometry.contentWidth, measureBlock, geometry);
  return seen;
}

describe('measureBlocksWithFloats — topAndBottom page-anchored image band', () => {
  test('reserves a full-width band at the resolved page anchor; body text flows below it', () => {
    const image = paraWithImage('p1', { distTop: 10, distBottom: 20 }).runs[0] as ImageRun;
    const seen = collectZonesByBlock([
      emptyPara('p0'),
      paraWithImage('p1', { distTop: 10, distBottom: 20 }),
      emptyPara('p2'),
    ]);

    // A page-relative anchor resolves against page geometry (content Y -marginTop),
    // via the SAME resolver the painter uses to place the image.
    const rawTopY = resolveAnchoredObjectVerticalTop(
      { width: image.width, height: image.height, position: image.position },
      0,
      GEOMETRY
    );
    expect(rawTopY).toBe(-GEOMETRY.marginTop);

    // The band reaches the paragraph BEFORE the anchor paragraph, like the
    // text-box banner does.
    const zones = seen[0];
    expect(zones).toHaveLength(1);
    const zone = zones![0];
    expect(zone.fullWidthBlock).toBe(true);
    expect(zone.leftMargin).toBe(0);
    expect(zone.rightMargin).toBe(0);
    // Band top clamps at the content edge (the image reaches up into the top
    // margin); the bottom is measured from the true top so it carries the full
    // image extent plus the bottom wrap distance.
    expect(zone.topY).toBe(0);
    expect(zone.bottomY).toBe(rawTopY + image.height + 20);
    expect(zone.bottomY).toBe(70);

    // Every block of the flow sees the band (it is re-anchored to block 0).
    expect(seen[1]).toHaveLength(1);
    expect(seen[2]).toHaveLength(1);

    // Body text flows below the band: a line at content Y 0 hops past it.
    expect(findClearLineY(0, 20, zones, GEOMETRY.contentWidth, 24)).toBe(zone.bottomY);
  });

  test('band top/bottom follow the anchor offset (page-relative posOffset)', () => {
    // page-relative posOffset 80px with marginTop 50 => raw top = 30.
    const seen = collectZonesByBlock([
      paraWithImage('p0', {
        distTop: 10,
        distBottom: 20,
        position: {
          horizontal: { relativeTo: 'column', align: 'center' },
          vertical: { relativeTo: 'page', posOffset: pixelsToEmu(80) },
        },
      }),
    ]);

    const zones = seen[0];
    expect(zones).toHaveLength(1);
    // 30 - distTop(10), and 30 + height(100) + distBottom(20).
    expect(zones![0].topY).toBe(20);
    expect(zones![0].bottomY).toBe(150);
  });

  test('an image entirely inside the top margin reserves no band', () => {
    // marginTop 200, page-relative top => raw top -200; height 100 => bottom -100.
    const seen = collectZonesByBlock(
      [
        paraWithImage('p0', {
          height: 100,
          wrapType: 'topAndBottom',
          position: {
            horizontal: { relativeTo: 'column', align: 'center' },
            vertical: { relativeTo: 'page', align: 'top' },
          },
        }),
      ],
      { ...GEOMETRY, marginTop: 200, contentHeight: 600 }
    );
    expect(seen[0]).toBeUndefined();
  });

  test('image band zone is identical to the text-box band zone', () => {
    const geometry = GEOMETRY;
    const box: TextBoxBlock = {
      kind: 'textBox',
      id: 'banner',
      pmStart: 0,
      pmEnd: 0,
      width: 600,
      height: 100,
      displayMode: 'block',
      wrapType: 'topAndBottom',
      distTop: 10,
      distBottom: 20,
      position: {
        horizontal: { relativeTo: 'column', align: 'center' },
        vertical: { relativeTo: 'page', posOffset: 0 },
      },
      content: [],
    } as unknown as TextBoxBlock;

    const textBoxZone = collectZonesByBlock([box], geometry)[0]?.[0];
    const imageZone = collectZonesByBlock(
      [paraWithImage('p0', { distTop: 10, distBottom: 20 })],
      geometry
    )[0]?.[0];

    // Downstream (groupOverlappingZones, paginator band reservation) must not be
    // able to tell the two apart.
    expect(imageZone).toEqual(textBoxZone);
  });

  test('paragraph-relative topAndBottom images keep the in-flow block layout', () => {
    const seen = collectZonesByBlock([
      paraWithImage('p0', {
        wrapType: 'topAndBottom',
        position: {
          horizontal: { relativeTo: 'column', align: 'center' },
          vertical: { relativeTo: 'paragraph', align: 'top' },
        },
      }),
    ]);
    // No band is reserved: the image still consumes its own line at the anchor.
    expect(seen[0]).toBeUndefined();
  });

  test('page-anchored square images keep their side exclusion', () => {
    const seen = collectZonesByBlock([
      paraWithImage('p0', {
        width: 100,
        height: 80,
        wrapType: 'square',
        displayMode: 'float',
        position: {
          horizontal: { relativeTo: 'column', align: 'left' },
          vertical: { relativeTo: 'page', align: 'top' },
        },
      }),
    ]);
    const zones = seen[0];
    expect(zones).toHaveLength(1);
    expect(zones![0].fullWidthBlock).toBeFalsy();
    expect(zones![0].leftMargin).toBeGreaterThan(0);
  });

  test('wrapNone (behind/inFront) page-anchored images reserve nothing', () => {
    const seen = collectZonesByBlock([
      paraWithImage('p0', {
        width: 100,
        height: 80,
        wrapType: 'behind',
        displayMode: 'float',
        position: {
          horizontal: { relativeTo: 'column', align: 'left' },
          vertical: { relativeTo: 'page', align: 'top' },
        },
      }),
    ]);
    expect(seen[0]).toBeUndefined();
  });
});
