#!/usr/bin/env bun
// Budget gate for the in-house TIFF transcoder
// (`packages/core/src/docx/tiffTranscode.ts`, issue #181).
//
// The transcoder ships inside `@xcrong/docx-editor-core`, which the adapter
// bundle-size parity gate does not see (react/vue externalize core), so its
// cost would otherwise drift unnoticed. Bundle the module in isolation with
// the same minifier the packages use and cap the gzip size: a 100KB-class
// image library dropped in here blows the ceiling, a baseline codec tweak
// does not.
//
// Usage: bun scripts/check-tiff-transcoder-size.mjs

import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTRY = path.resolve(__dirname, '..', 'packages/core/src/docx/tiffTranscode.ts');
// Measured ~2.4 KiB gzip for the baseline codec set (8-bit RGB/gray/palette,
// LZW/PackBits/Predictor 2, stored-deflate PNG encoder). The headroom fits a
// small follow-up codec (e.g. CCITT G4) but not a vendored image library.
const MAX_GZIP_BYTES = 6144;

const result = await Bun.build({ entrypoints: [ENTRY], minify: true, target: 'browser' });
if (!result.success) {
  console.error('✗ TIFF transcoder size check: bundle failed');
  for (const log of result.logs) console.error(log);
  process.exit(2);
}

const minified = new Uint8Array(await result.outputs[0].arrayBuffer());
const gzip = gzipSync(minified).byteLength;
const mark = gzip > MAX_GZIP_BYTES ? '✗' : '✓';
console.log(
  `${mark} tiff transcoder: ${minified.length}B minified, ${gzip}B gzip (limit ${MAX_GZIP_BYTES}B)`
);

if (gzip > MAX_GZIP_BYTES) {
  console.error(
    `TIFF transcoder exceeds the ${MAX_GZIP_BYTES}B gzip budget — trim it or raise the ceiling deliberately.`
  );
  process.exit(1);
}
