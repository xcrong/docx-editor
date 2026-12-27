# Proposal

## Why

Editing cost currently scales with document size instead of with the edit. Every keystroke re-converts, re-measures, re-paginates and re-paints the entire document, and rebuilds the entire Document model. Measured on a ~300-page document: the pagination stage (`layoutDocument`) is only ~0.8 ms, while full conversion (~4 ms) and the per-keystroke model rebuild (~7 ms) dominate — and the browser-side repaint of every rendered page is larger still. The two "incremental" paths that already exist never fire: block identities are regenerated on every pass, so page fingerprints never match, and documents under 8 pages never enter the incremental paint path at all. The project's own perf gate accepts 500 ms per keystroke.

## What Changes

- Give every flow block a stable identity derived from the document, replacing the per-pass counter; give block-level SDT groups a stable identity too (today `sdt@${pos}` is position-derived).
- Reuse conversion and measurement results for blocks whose source node, width and effective floating exclusions are unchanged; only the changed range is re-converted and re-measured. Any reused block's PM positions are rebased at every nesting level (runs, table cells, text box blocks, inline SDTs), and measurement keys include the block's contextual-spacing suppression state.
- Reuse page and fragment objects across pagination passes, and reuse footnote/endnote conversion and seed stabilization work when no footnote-relevant input changed (keyed on content and render options, not absolute reference positions).
- Make painting incremental for documents of every size: keep per-page render state, reuse the page frame and the unchanged fragment DOM, and re-anchor painted document positions after an edit by the cumulative shift since the last paint. Fragment/page change signatures include source content version, so a same-geometry edit still repaints. Paint-affecting options invalidate globally, while header/footer content changes repaint only header/footer regions without discarding body fragment DOM.
- Close the measurement-cache correctness gaps that reuse would otherwise expose: letter spacing, tab stops, list-marker width (inline-marker case), run vertical alignment / superscript / subscript, character scaling, caps / small caps, hidden text, default tab stop, cross-width slots, floating-zone expiry, and contextual-spacing neighbour dependence.
- Remove in-place layout mutations that would corrupt shared memoised data: contextual spacing becomes an overlay, SDT stamping is copy-on-write, `extendMarginsForHeaderFooter` stops mutating `sectionBreak.margins`, and reused page objects are not mutated across passes.
- Bound per-edit transaction work to the changed range (paragraph-id allocation with a maintained uniqueness index, paragraph counting, selection-context comparison and paragraph-index lookup in both `selectionTracker` and `selectionState`).
- Stop rebuilding the Document model on every keystroke: the layout pass reads a load-time `packageSource` that is refreshed on Document-level edits (page setup, footnote/endnote properties, watermark, header/footer), the model is materialized on demand or once per frame, and change detection uses a revision maintained by every Document mutation entry point instead of serializing the model.

## Capabilities

### New Capabilities

- `incremental-layout`: stable block identity (including SDT groups), changed-range tracking, and reuse of conversion, measurement, pagination, numbering and footnote/endnote work across edits.
- `incremental-paint`: incremental DOM updates of pages and fragments, re-anchoring of document positions, and equivalence of the incrementally painted result to a full render.
- `bounded-edit-cost`: per-edit work outside the paint path bounded by the extent of the edit (transaction-scoped scans, on-demand model materialization, non-serializing change detection).

### Modified Capabilities

None — no existing capability's requirements change.

## Impact

- `packages/core`: `layout-bridge` (conversion, measurement, footnote layout, header/footer margin extension), `layout-engine` (pagination, contextual spacing, floating table demotion), `layout-painter` (render pages, fragments, header/footer, lines, tables, virtualization), `editor` (engine transaction loop, layout compute, document model sync, memo reset), `prosemirror` (plugins that scan on transaction, `selectionState`, `fromProseDoc`).
- `packages/react` and `packages/vue`: shared through the engine seam; the adapter measurer, layout-trigger hooks (font-load cache reset) and document-sync hooks are touched, and both adapters must stay at parity.
- Public API snapshots (`docs/api/…`) for new exported symbols and behavior changes: `layoutDocument` no longer mutates `blocks`, `RenderPageOptions` gains interactivity/invalidation inputs, `renderPage` splits frame + patch, `PipelineTimings` gains phases (all `@public` → minor bump + `bun run api:extract`).
- Painted DOM contract: `data-block-id` values change from `block-<n>` to the stable key (contains `/`, `:`, `#` — consumers must not build unescaped CSS attribute selectors from it; `data-sdt-group-id` changes from `sdt@<pos>` to the stable group key).
- No DOCX format change and no change to rendered output: painted output must stay Word-identical.
- Changesets: patch for internal-only stages, minor for stages that change public API snapshots.
