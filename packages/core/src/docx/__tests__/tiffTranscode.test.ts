import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import JSZip from 'jszip';
import { decodeTiff, encodePng, transcodeTiffToPng } from '../tiffTranscode';
import { parseDocx } from '../parser';

interface Tag {
  id: number;
  type: 3 | 4;
  values: number[];
}

const tag = (id: number, values: number[], type: 3 | 4 = 3): Tag => ({ id, type, values });

function tagBytes(t: Tag, le: boolean): Uint8Array {
  const size = t.type === 3 ? 2 : 4;
  const out = new Uint8Array(t.values.length * size);
  const dv = new DataView(out.buffer);
  t.values.forEach((v, i) => {
    if (t.type === 3) dv.setUint16(i * 2, v, le);
    else dv.setUint32(i * 4, v, le);
  });
  return out;
}

// Writes a baseline TIFF: header, first IFD, tag values, then strip payloads.
function buildTiff(
  le: boolean,
  inputTags: Tag[],
  strips: Uint8Array[],
  extraStripTags = false
): Uint8Array {
  const stripOffsets = tag(0x0111, new Array(strips.length).fill(0), 4);
  const stripCounts = tag(
    0x0117,
    strips.map((s) => s.length),
    4
  );
  const all = extraStripTags
    ? inputTags
    : [...inputTags.filter((t) => t.id !== 0x0111 && t.id !== 0x0117), stripOffsets, stripCounts];
  const ifdSize = 2 + all.length * 12 + 4;
  const sizeOf = (t: Tag) => t.values.length * (t.type === 3 ? 2 : 4);
  let extraLen = 0;
  for (const t of all) {
    const n = sizeOf(t);
    if (n > 4) extraLen += n + (n & 1);
  }
  const stripBase = 8 + ifdSize + extraLen;
  let dataEnd = stripBase;
  for (let i = 0; i < strips.length; i++) {
    stripOffsets.values[i] = dataEnd;
    dataEnd += strips[i].length;
  }
  const out = new Uint8Array(dataEnd);
  const dv = new DataView(out.buffer);
  out[0] = le ? 0x49 : 0x4d;
  out[1] = out[0];
  dv.setUint16(2, 42, le);
  dv.setUint32(4, 8, le);
  dv.setUint16(8, all.length, le);
  let entry = 10;
  let pos = 8 + ifdSize;
  for (const t of all) {
    dv.setUint16(entry, t.id, le);
    dv.setUint16(entry + 2, t.type, le);
    dv.setUint32(entry + 4, t.values.length, le);
    const bytes = tagBytes(t, le);
    if (bytes.length <= 4) out.set(bytes, entry + 8);
    else {
      if (pos & 1) pos++;
      dv.setUint32(entry + 8, pos, le);
      out.set(bytes, pos);
      pos += bytes.length;
    }
    entry += 12;
  }
  dv.setUint32(8 + 2 + all.length * 12, 0, le);
  let p = stripBase;
  for (const s of strips) {
    out.set(s, p);
    p += s.length;
  }
  return out;
}

// Standard required tags for an 8-bit single-strip image.
function baseTags(width: number, height: number, spp = 3, photo = 2): Tag[] {
  return [
    tag(0x0100, [width], 4),
    tag(0x0101, [height], 4),
    tag(0x0102, spp === 1 ? [8] : Array(spp).fill(8)),
    tag(0x0103, [1]),
    tag(0x0106, [photo]),
    tag(0x0112, [1]),
    tag(0x0115, [spp]),
    tag(0x0116, [height], 4),
    tag(0x011c, [1]),
  ];
}

function patchTags(tags: Tag[], patch: Tag[]): Tag[] {
  const out = [...tags];
  for (const p of patch) {
    const i = out.findIndex((t) => t.id === p.id);
    if (i >= 0) out[i] = p;
    else out.push(p);
  }
  return out;
}

function packBits(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    let run = 1;
    while (i + run < data.length && data[i + run] === data[i] && run < 128) run++;
    if (run >= 3) {
      out.push(257 - run, data[i]);
      i += run;
    } else {
      const start = i;
      let lit = 0;
      while (i < data.length && lit < 128) {
        run = 1;
        while (i + run < data.length && data[i + run] === data[i] && run < 128) run++;
        if (run >= 3) break;
        i += run;
        lit += run;
      }
      out.push(lit - 1, ...data.subarray(start, i));
    }
  }
  return new Uint8Array(out);
}

// TIFF LZW encoder (MSB-first, early-change code width) for small test strips.
function lzwEncode(data: Uint8Array): Uint8Array {
  const dict = new Map<number, number>();
  let next = 258;
  let size = 9;
  let bits = 0;
  let bitCount = 0;
  const out: number[] = [];
  const emit = (code: number) => {
    for (let i = size - 1; i >= 0; i--) {
      bits = (bits << 1) | ((code >> i) & 1);
      if (++bitCount === 8) {
        out.push(bits);
        bits = 0;
        bitCount = 0;
      }
    }
  };
  emit(256);
  let prefix = data[0] ?? 0;
  for (let i = 1; i < data.length; i++) {
    const c = data[i];
    const key = ((prefix + 256) << 8) | c;
    const code = dict.get(key);
    if (code !== undefined) {
      prefix = code;
    } else {
      emit(prefix);
      if (next < 4096) {
        dict.set(key, next++);
        if (next === 1 << size && size < 12) size++;
      } else {
        emit(256);
        dict.clear();
        next = 258;
        size = 9;
      }
      prefix = c;
    }
  }
  emit(prefix);
  emit(257);
  if (bitCount > 0) out.push(bits << (8 - bitCount));
  return new Uint8Array(out);
}

function quadrants(width: number, height: number): Uint8Array {
  const px = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 3;
      const red = x < width / 2 === y < height / 2;
      px[p] = red ? 0xff : 0x00;
      px[p + 1] = 0x00;
      px[p + 2] = red ? 0x00 : 0xff;
    }
  }
  return px;
}

function noise(width: number, height: number): Uint8Array {
  const px = new Uint8Array(width * height * 3);
  let seed = 12345;
  for (let i = 0; i < px.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    px[i] = (seed >>> 16) & 0xff;
  }
  return px;
}

function readPngChunks(png: Uint8Array): { ihdr: Uint8Array; idat: Uint8Array[] } {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let ihdr = new Uint8Array(0);
  const idat: Uint8Array[] = [];
  let lastType = '';
  let p = 8;
  while (p + 12 <= png.length) {
    const len = (png[p] << 24) | (png[p + 1] << 16) | (png[p + 2] << 8) | png[p + 3];
    const type = typeOf(png[p + 4], png[p + 5], png[p + 6], png[p + 7]);
    expect(p + 12 + len).toBeLessThanOrEqual(png.length);
    if (type === 'IHDR') ihdr = png.slice(p + 8, p + 8 + len);
    if (type === 'IDAT') idat.push(png.slice(p + 8, p + 8 + len));
    lastType = type;
    p += 12 + len;
  }
  expect(p).toBe(png.length);
  expect(lastType).toBe('IEND');
  return { ihdr, idat };
}

function typeOf(a: number, b: number, c: number, d: number): string {
  return String.fromCharCode(a, b, c, d);
}

describe('decodeTiff', () => {
  test('decodes uncompressed RGB (little-endian)', () => {
    const px = quadrants(4, 4);
    const tiff = buildTiff(true, baseTags(4, 4), [px]);
    const got = decodeTiff(tiff);
    expect(got).not.toBeNull();
    expect(got!.width).toBe(4);
    expect(got!.height).toBe(4);
    expect([...got!.rgba.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...got!.rgba.slice(3 * 4, 3 * 4 + 4)]).toEqual([0, 0, 255, 255]);
    expect([...got!.rgba.slice(12 * 4, 12 * 4 + 4)]).toEqual([0, 0, 255, 255]);
    expect([...got!.rgba.slice(15 * 4, 15 * 4 + 4)]).toEqual([255, 0, 0, 255]);
  });

  test('decodes grayscale BlackIsZero and WhiteIsZero', () => {
    const gray = new Uint8Array([0, 64, 128, 255, 10, 20, 30, 40, 1, 2, 3, 4]);
    const black = buildTiff(true, baseTags(4, 3, 1, 1), [gray]);
    const white = buildTiff(false, baseTags(4, 3, 1, 0), [gray]);
    expect([...decodeTiff(black)!.rgba.slice(0, 8)]).toEqual([0, 0, 0, 255, 64, 64, 64, 255]);
    expect([...decodeTiff(white)!.rgba.slice(0, 8)]).toEqual([
      255, 255, 255, 255, 191, 191, 191, 255,
    ]);
  });

  test('decodes palette color via ColorMap', () => {
    const colorMap = new Array<number>(768).fill(0);
    colorMap[0] = 0xffff; // index 0 -> white
    colorMap[256] = 0xffff;
    colorMap[512] = 0xffff;
    colorMap[1] = 0;
    colorMap[257] = 0;
    colorMap[513] = 0xffff; // index 1 -> blue
    const tags = patchTags(baseTags(2, 1, 1, 3), [tag(0x0140, colorMap)]);
    const got = decodeTiff(buildTiff(true, tags, [new Uint8Array([0, 1])]));
    expect([...got!.rgba]).toEqual([255, 255, 255, 255, 0, 0, 255, 255]);
  });

  test('decodes PackBits strips', () => {
    const px = quadrants(4, 4);
    const tags = patchTags(baseTags(4, 4), [tag(0x0103, [32773])]);
    const got = decodeTiff(buildTiff(true, tags, [packBits(px)]));
    const expected: number[] = [];
    for (let i = 0; i < px.length; i += 3) expected.push(px[i], px[i + 1], px[i + 2], 255);
    expect([...got!.rgba]).toEqual(expected);
  });

  test('decodes LZW strips with code-width growth', () => {
    const w = 48;
    const h = 48;
    const px = noise(w, h);
    const tags = patchTags(baseTags(w, h), [tag(0x0103, [5])]);
    const got = decodeTiff(buildTiff(true, tags, [lzwEncode(px)]));
    expect(got).not.toBeNull();
    expect(got!.rgba.length).toBe(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 3;
        const q = (y * w + x) * 4;
        expect([...got!.rgba.slice(q, q + 4)]).toEqual([px[p], px[p + 1], px[p + 2], 255]);
      }
    }
  });

  test('decodes Predictor 2 horizontal differencing', () => {
    const px = quadrants(4, 4);
    const diff = new Uint8Array(px);
    for (let y = 0; y < 4; y++) {
      for (let i = y * 12 + 3; i < (y + 1) * 12; i++) {
        diff[i] = (px[i] - px[i - 3]) & 0xff;
      }
    }
    const tags = patchTags(baseTags(4, 4), [tag(0x013d, [2])]);
    const got = decodeTiff(buildTiff(true, tags, [diff]));
    expect([...got!.rgba.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...got!.rgba.slice(3 * 4, 3 * 4 + 4)]).toEqual([0, 0, 255, 255]);
  });

  test('decodes big-endian multi-strip TIFF', () => {
    const px = quadrants(4, 4);
    const tags = patchTags(baseTags(4, 4), [tag(0x0116, [2], 4)]);
    const got = decodeTiff(buildTiff(false, tags, [px.subarray(0, 24), px.subarray(24)]));
    expect([...got!.rgba.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...got!.rgba.slice(15 * 4, 15 * 4 + 4)]).toEqual([255, 0, 0, 255]);
  });

  test('reads alpha from ExtraSamples', () => {
    const px = new Uint8Array([10, 20, 30, 128, 40, 50, 60, 255]);
    const tags = patchTags(baseTags(2, 1, 4, 2), [tag(0x0152, [2])]);
    const got = decodeTiff(buildTiff(true, tags, [px]));
    expect([...got!.rgba]).toEqual([10, 20, 30, 128, 40, 50, 60, 255]);
  });

  test('rejects unsupported variants and malformed input without throwing', () => {
    const px = quadrants(2, 2);
    const cases: Uint8Array[] = [
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x0102, [16, 16, 16])]), [new Uint8Array(24)]),
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x0103, [4])]), [px]),
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x0100, [9000], 4)]), [px]),
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x0100, [8192], 4), tag(0x0101, [8192], 4)]), [
        px,
      ]),
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x011c, [2])]), [px]),
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x0112, [6])]), [px]),
      buildTiff(true, patchTags(baseTags(2, 2), [tag(0x0142, [16])]), [px]),
      buildTiff(
        true,
        baseTags(2, 2).filter((t) => t.id !== 0x0103),
        [px]
      ),
      buildTiff(true, baseTags(2, 2), [px]).subarray(0, 40),
      buildTiff(true, baseTags(2, 2), [px], true),
      new Uint8Array(0),
      new Uint8Array(64).fill(0x41),
    ];
    for (const c of cases) {
      expect(() => decodeTiff(c)).not.toThrow();
      expect(decodeTiff(c)).toBeNull();
    }
  });

  test('bounds LZW decompression to the expected strip size', () => {
    const px = quadrants(4, 4);
    const tiff = buildTiff(true, patchTags(baseTags(4, 4), [tag(0x0103, [5])]), [lzwEncode(px)]);
    const dv = new DataView(tiff.buffer);
    const entries = dv.getUint16(8, true);
    for (let i = 0; i < entries; i++) {
      const e = 10 + i * 12;
      if (dv.getUint16(e, true) === 0x0117) dv.setUint32(e + 8, 1, true);
    }
    expect(decodeTiff(tiff)).toBeNull();
  });

  test('returns null for the corrupt 256-byte tiff-image.docx fixture', async () => {
    const zip = await JSZip.loadAsync(
      readFileSync(resolve(process.cwd(), 'e2e/fixtures/tiff-image.docx'))
    );
    const bytes = await zip.file('word/media/image1.tif')!.async('uint8array');
    expect(bytes.length).toBe(256);
    expect(decodeTiff(bytes)).toBeNull();
    expect(transcodeTiffToPng(bytes)).toBeNull();
  });
});

describe('encodePng', () => {
  test('produces a decodable RGBA8 PNG with filter-0 scanlines', () => {
    const w = 4;
    const h = 3;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = i & 0xff;
    const png = encodePng(w, h, rgba);
    const { ihdr, idat } = readPngChunks(png);
    expect(ihdr.length).toBe(13);
    expect(new DataView(ihdr.buffer, ihdr.byteOffset).getUint32(0, false)).toBe(w);
    expect(new DataView(ihdr.buffer, ihdr.byteOffset).getUint32(4, false)).toBe(h);
    expect(ihdr[8]).toBe(8); // bit depth
    expect(ihdr[9]).toBe(6); // RGBA
    expect(ihdr[10]).toBe(0);
    expect(ihdr[11]).toBe(0);
    expect(ihdr[12]).toBe(0);

    const raw = inflateSync(Buffer.concat(idat.map((b) => Buffer.from(b))));
    const stride = w * 4;
    expect(raw.length).toBe(h * (1 + stride));
    for (let y = 0; y < h; y++) {
      expect(raw[y * (1 + stride)]).toBe(0);
      expect([...raw.subarray(y * (1 + stride) + 1, (y + 1) * (1 + stride))]).toEqual([
        ...rgba.subarray(y * stride, (y + 1) * stride),
      ]);
    }
  });

  test('handles payloads larger than one deflate stored block', () => {
    const w = 100;
    const h = 200;
    const rgba = new Uint8ClampedArray(w * h * 4).fill(0x80);
    const { idat } = readPngChunks(encodePng(w, h, rgba));
    const raw = inflateSync(Buffer.concat(idat.map((b) => Buffer.from(b))));
    expect(raw.length).toBe(h * (1 + w * 4));
  });
});

describe('parseDocx — TIFF media', () => {
  test('transcodes a valid TIFF to a PNG data URL while keeping original bytes', async () => {
    const zip = await JSZip.loadAsync(
      readFileSync(resolve(process.cwd(), 'e2e/fixtures/tiff-decodable.docx'))
    );
    const original = await zip.file('word/media/image1.tif')!.async('uint8array');
    const doc = await parseDocx(
      readFileSync(resolve(process.cwd(), 'e2e/fixtures/tiff-decodable.docx'))
    );
    const media = doc.package.media!.get('word/media/image1.tif');
    expect(media).toBeDefined();
    expect(media!.mimeType).toBe('image/tiff');
    expect([...new Uint8Array(media!.data)]).toEqual([...original]);
    expect(media!.dataUrl?.startsWith('data:image/png;base64,')).toBe(true);
  });
});
