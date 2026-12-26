// In-house baseline TIFF → PNG transcoder. Kept internal to the parser so
// images render in browsers without bundling an image library or changing the
// public API; unsupported TIFF variants leave the original data URL intact.

const MAX_DIM = 8192;
const MAX_PIXELS = 40_000_000;
const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8] as const;

interface TiffTag {
  type: number;
  count: number;
  inlineAt: number;
  valueAt: number;
}

export function decodeTiff(
  bytes: Uint8Array
): { width: number; height: number; rgba: Uint8ClampedArray } | null {
  try {
    return decodeTiffInner(bytes);
  } catch {
    return null;
  }
}

function decodeTiffInner(
  bytes: Uint8Array
): { width: number; height: number; rgba: Uint8ClampedArray } | null {
  if (bytes.length < 8) return null;
  const le =
    bytes[0] === 0x49 && bytes[1] === 0x49
      ? true
      : bytes[0] === 0x4d && bytes[1] === 0x4d
        ? false
        : null;
  if (le === null) return null;

  const u16 = (off: number): number =>
    le ? bytes[off] | (bytes[off + 1] << 8) : (bytes[off] << 8) | bytes[off + 1];
  const u32 = (off: number): number =>
    le
      ? (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) | (bytes[off + 3] << 24)) >>> 0
      : ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>>
        0;

  if (u16(2) !== 42) return null;
  const ifd = u32(4);
  if (ifd + 2 > bytes.length) return null;
  const entryCount = u16(ifd);
  if (entryCount === 0 || ifd + 2 + entryCount * 12 > bytes.length) return null;

  const tags = new Map<number, TiffTag>();
  for (let i = 0; i < entryCount; i++) {
    const e = ifd + 2 + i * 12;
    const id = u16(e);
    if (!tags.has(id)) {
      tags.set(id, {
        type: u16(e + 2),
        count: u32(e + 4),
        inlineAt: e + 8,
        valueAt: u32(e + 8),
      });
    }
  }

  const values = (id: number, allowed: readonly number[], maxCount: number): number[] | null => {
    const t = tags.get(id);
    if (!t || !allowed.includes(t.type) || t.count === 0 || t.count > maxCount) return null;
    const size = TYPE_SIZES[t.type] ?? 0;
    if (!size) return null;
    const total = t.count * size;
    const start = total <= 4 ? t.inlineAt : t.valueAt;
    if (start > bytes.length || start + total > bytes.length) return null;
    const out: number[] = [];
    for (let i = 0; i < t.count; i++) {
      const p = start + i * size;
      out.push(size === 1 ? bytes[p] : size === 2 ? u16(p) : u32(p));
    }
    return out;
  };
  const scalar = (id: number, allowed: readonly number[]): number | undefined =>
    values(id, allowed, 1)?.[0];

  // Tiled TIFFs use a different offset/byte-count scheme than strips.
  if (tags.has(0x0142) || tags.has(0x0143) || tags.has(0x0144) || tags.has(0x0145)) return null;

  const width = scalar(0x0100, [3, 4]);
  const height = scalar(0x0101, [3, 4]);
  if (width === undefined || height === undefined) return null;
  if (
    width <= 0 ||
    height <= 0 ||
    width > MAX_DIM ||
    height > MAX_DIM ||
    width * height > MAX_PIXELS
  ) {
    return null;
  }

  const compression = scalar(0x0103, [3]);
  const photo = scalar(0x0106, [3]);
  if (compression === undefined || photo === undefined) return null;
  if (compression !== 1 && compression !== 5 && compression !== 32773) return null;
  if (photo !== 0 && photo !== 1 && photo !== 2 && photo !== 3) return null;

  const spp = scalar(0x0115, [3]) ?? 1;
  if (spp !== 1 && spp !== 3 && spp !== 4) return null;
  if ((photo === 0 || photo === 1 || photo === 3) && spp !== 1) return null;
  if (photo === 2 && spp < 3) return null;

  const bps = values(0x0102, [3], 4);
  if (!bps || (bps.length !== 1 && bps.length !== spp) || bps.some((b) => b !== 8)) return null;

  if ((scalar(0x010a, [3]) ?? 1) !== 1) return null;
  if ((scalar(0x0112, [3]) ?? 1) !== 1) return null;
  if ((scalar(0x011c, [3]) ?? 1) !== 1) return null;
  const predictor = scalar(0x013d, [3]) ?? 1;
  if (predictor !== 1 && predictor !== 2) return null;

  // ExtraSamples 1/2 mark an associated/unassociated alpha channel.
  const extra = values(0x0152, [3], 4);
  const alphaIndex = spp === 4 && extra && extra.some((v) => v === 1 || v === 2) ? 3 : -1;
  const colorMap = photo === 3 ? values(0x0140, [3], 768) : null;
  if (photo === 3 && (!colorMap || colorMap.length !== 768)) return null;

  const rowsPerStrip = scalar(0x0116, [3, 4]);
  if (rowsPerStrip === undefined || rowsPerStrip <= 0) return null;
  const stripCount = Math.ceil(height / rowsPerStrip);
  if (stripCount < 1 || stripCount > bytes.length) return null;

  const offsets = values(0x0111, [3, 4], stripCount);
  const counts = values(0x0117, [3, 4], stripCount);
  if (!offsets || !counts || offsets.length !== stripCount || counts.length !== stripCount) {
    return null;
  }

  const map8 = colorMap ? (i: number) => Math.round((colorMap[i] * 255) / 65535) : null;
  const rowBytes = width * spp;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let s = 0; s < stripCount; s++) {
    const off = offsets[s];
    const len = counts[s];
    if (off + len > bytes.length) return null;
    const rows = Math.min(rowsPerStrip, height - s * rowsPerStrip);
    const expected = rowBytes * rows;
    const strip = bytes.subarray(off, off + len);
    let raw: Uint8Array;
    if (compression === 1) {
      if (len < expected) return null;
      raw =
        predictor === 2 ? new Uint8Array(strip.subarray(0, expected)) : strip.subarray(0, expected);
    } else {
      const out = compression === 5 ? lzwDecode(strip, expected) : packBitsDecode(strip, expected);
      if (!out || out.length !== expected) return null;
      raw = out;
    }
    if (predictor === 2) {
      for (let y = 0; y < rows; y++) {
        const rowStart = y * rowBytes;
        for (let i = spp; i < rowBytes; i++) {
          raw[rowStart + i] = (raw[rowStart + i] + raw[rowStart + i - spp]) & 0xff;
        }
      }
    }
    for (let y = 0; y < rows; y++) {
      const rowStart = y * rowBytes;
      const outRow = (s * rowsPerStrip + y) * width * 4;
      for (let x = 0; x < width; x++) {
        const si = rowStart + x * spp;
        const di = outRow + x * 4;
        if (photo === 2) {
          rgba[di] = raw[si];
          rgba[di + 1] = raw[si + 1];
          rgba[di + 2] = raw[si + 2];
          rgba[di + 3] = alphaIndex === 3 ? raw[si + 3] : 255;
        } else if (photo === 3 && map8) {
          const idx = raw[si];
          rgba[di] = map8(idx);
          rgba[di + 1] = map8(256 + idx);
          rgba[di + 2] = map8(512 + idx);
          rgba[di + 3] = 255;
        } else {
          const v = photo === 0 ? 255 - raw[si] : raw[si];
          rgba[di] = v;
          rgba[di + 1] = v;
          rgba[di + 2] = v;
          rgba[di + 3] = 255;
        }
      }
    }
  }
  return { width, height, rgba };
}

function lzwDecode(input: Uint8Array, expected: number): Uint8Array | null {
  const out = new Uint8Array(expected);
  let outLen = 0;
  // Prefix/suffix representation keeps the dictionary at O(4096) even for long runs.
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);
  let codeSize = 9;
  let next = 258;
  let prev = -1;
  let bitPos = 0;
  const totalBits = input.length * 8;

  while (bitPos + codeSize <= totalBits) {
    let code = 0;
    for (let i = 0; i < codeSize; i++) {
      code = (code << 1) | ((input[bitPos >> 3] >> (7 - (bitPos & 7))) & 1);
      bitPos++;
    }
    if (code === 257) return outLen === expected ? out : null;
    if (code === 256) {
      codeSize = 9;
      next = 258;
      prev = -1;
      continue;
    }
    let first = 0;
    let len = 0;
    if (code < 256) {
      stack[0] = code;
      first = code;
      len = 1;
    } else if (code < next || (code === next && prev !== -1)) {
      let cur = code === next ? prev : code;
      while (cur >= 258) {
        if (len >= stack.length) return null;
        stack[len++] = suffix[cur];
        cur = prefix[cur];
      }
      if (cur < 0 || cur > 255 || len >= stack.length) return null;
      stack[len++] = cur;
      first = stack[len - 1];
    } else {
      return null;
    }
    const kwkwk = code === next;
    if (outLen + len + (kwkwk ? 1 : 0) > expected) return null;
    for (let i = len - 1; i >= 0; i--) out[outLen++] = stack[i];
    if (kwkwk) out[outLen++] = first;
    if (prev !== -1 && next < 4096) {
      prefix[next] = prev;
      suffix[next] = first;
      next++;
      // TIFF LZW uses early change: width bumps before the next code boundary.
      if (next === (1 << codeSize) - 1 && codeSize < 12) codeSize++;
    }
    prev = code;
  }
  return null;
}

function packBitsDecode(input: Uint8Array, expected: number): Uint8Array | null {
  const out = new Uint8Array(expected);
  let outLen = 0;
  let i = 0;
  while (i < input.length) {
    const ctrlByte = input[i++];
    const ctrl = ctrlByte > 127 ? ctrlByte - 256 : ctrlByte;
    if (ctrl >= 0) {
      const count = ctrl + 1;
      if (i + count > input.length || outLen + count > expected) return null;
      for (let k = 0; k < count; k++) out[outLen++] = input[i++];
    } else if (ctrl !== -128) {
      if (i >= input.length || outLen + 1 - ctrl > expected) return null;
      const value = input[i++];
      const count = 1 - ctrl;
      for (let k = 0; k < count; k++) out[outLen++] = value;
    }
  }
  return outLen === expected ? out : null;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  let i = 0;
  while (i < bytes.length) {
    const end = Math.min(i + 5552, bytes.length);
    while (i < end) {
      a += bytes[i++];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

export function encodePng(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  if (rgba.length < width * height * 4) throw new Error('RGBA buffer too small');
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + stride)] = 0; // filter None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (1 + stride) + 1);
  }

  // STORED deflate blocks avoid a zlib dependency while producing a valid stream.
  const blockCount = Math.max(1, Math.ceil(raw.length / 65535));
  const idat = new Uint8Array(2 + blockCount * 5 + raw.length + 4);
  let p = 0;
  idat[p++] = 0x78;
  idat[p++] = 0x01;
  let src = 0;
  for (let block = 0; block < blockCount; block++) {
    const len = Math.min(65535, raw.length - src);
    idat[p++] = src + len === raw.length ? 1 : 0;
    idat[p++] = len & 0xff;
    idat[p++] = len >>> 8;
    idat[p++] = ~len & 0xff;
    idat[p++] = ~len >>> 8;
    idat.set(raw.subarray(src, src + len), p);
    p += len;
    src += len;
  }
  const adler = adler32(raw);
  idat[p++] = (adler >>> 24) & 0xff;
  idat[p++] = (adler >>> 16) & 0xff;
  idat[p++] = (adler >>> 8) & 0xff;
  idat[p++] = adler & 0xff;

  const ihdr = new Uint8Array(13);
  const ihdrDv = new DataView(ihdr.buffer);
  ihdrDv.setUint32(0, width, false);
  ihdrDv.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks = [
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const png = new Uint8Array(total);
  let q = 0;
  for (const c of chunks) {
    png.set(c, q);
    q += c.length;
  }
  return png;
}

export function transcodeTiffToPng(bytes: Uint8Array): Uint8Array | null {
  try {
    const decoded = decodeTiff(bytes);
    return decoded ? encodePng(decoded.width, decoded.height, decoded.rgba) : null;
  } catch {
    return null;
  }
}
