# Tasks

## 1. Instrumentation and baseline

- [ ] 1.1 Extend `PipelineTimings`/`DocxEditorEngine.getTimings()` with the phases the stages will need (convert, measure, layout, paint, footnote, document-sync) — no new counters module
- [ ] 1.2 Expose the timings to Playwright through the demo e2e hooks (`examples/vite/src/e2eHooks.ts`, `examples/vue/src/App.vue`)
- [ ] 1.3 Record a wall-time baseline (including `paintMs`) on the large fixture (`e2e/fixtures/issue-68-large.docx`) and on a <8-page document; commit it under `e2e/perf-baselines/`
- [ ] 1.4 Add a small-document perf spec (<8 pages) asserting the incremental update kind once stage 5 lands
- [ ] 1.5 Ratchet the 500 ms per-keystroke gate after the paint stage lands (leave the threshold untouched until then)

## 2. Purity prerequisites

- [ ] 2.1 Replace `applyContextualSpacing` in-place mutation with a suppression overlay (index/map `{ before, after }`) read by both measurement and pagination; `getSpacingBefore/After` accept the overlay
- [ ] 2.2 Move contextual-spacing resolution out of `layoutDocument` to before measurement; keep `layoutDocument`'s external behaviour documented (`@public`, no longer mutates `blocks`; snapshot update)
- [ ] 2.3 Unify spacing accounting that is currently double-counted/mixed: `measureParagraph` `totalHeight` includes `spacing.before/after` while `columnBalancing.ts:19` adds them again and `keep-together.ts:137` reads raw attrs; pick one owner (overlay read in pagination vs included in measure) and prove pagination output unchanged with a corpus oracle
- [ ] 2.4 Make `toFlowBlocks`'s `sdtGroups` stamping copy-on-write (`toFlowBlocks.ts:908-911`)
- [ ] 2.5 Document `demoteBlockLikeFloatingTables`'s per-pass block reallocation and keep any memo keyed on the pre-demote node (measure slots findable from the demoted shallow copy)
- [ ] 2.6 Stop `extendMarginsForHeaderFooter` mutating `sectionBreak.margins` in place (`headerFooterMargins.ts:133`) — return adjusted margins or copy before mutate so memoised section-break templates never accumulate margins
- [ ] 2.7 Make reused page/fragment objects immutable to later stages: `stabilizeFootnoteLayout` and any consumer that writes `page.footnoteIds`/`footnoteColumns` copies before write (or reuse is applied after stabilization with footnote metadata folded into the page signature)
- [ ] 2.8 Test: `layoutDocument` does not mutate its `blocks` argument (deep-freeze/clone-compare)
- [ ] 2.9 Test: a contextual-spacing pair is measured with `after === 0` (covers the `columnBalancing.ts:19` / `keep-together.ts:137` mixing) and pagination output is byte-identical before/after the spacing unification

## 3. Cheap correctness and performance fixes

- [ ] 3.1 Clear floating exclusion zones once flow position passes their `bottomY` (`measureBlocksPipeline.ts:166-171`); add a test that trailing blocks receive no zones and measure as float-free
- [ ] 3.2 Stop measuring floating tables twice per pass (`measureBlocksPipeline.ts:425` + `:165`)
- [ ] 3.3 Stamp `DOC_REVISION` on the Document produced by `fromProseDoc` and replace the two `JSON.stringify` calls in React history `isEqual` with a revision compare; expose a revision-bump helper from core and call it from every Document mutation entry point (page setup, footnote/endnote props, HF save, watermark, load, undo/redo restore); cache the last materialised `(pmDoc, baseDocument)` → `{ document, revision }` so repeated `getDocument()` reads keep the same revision
- [ ] 3.4 Add the missing measurement-affecting inputs to the paragraph cache key: `letterSpacing`, `tabs`, list-marker text/font/suffix, vertical alignment (subscript/superscript/baseline `positionPx`/`vertAlign`), `horizontalScale` (character scaling), `allCaps`, `smallCaps`, `hidden`, `defaultTabStopTwips`, and contextual-spacing suppression state (Stage 2 dependency)
- [ ] 3.4a Document that measurement does not honor `horizontalScale`/`allCaps`/`smallCaps`/`hidden`/superscript today (keying them prevents cross-property reuse only); file or note the fidelity follow-up rather than changing output in this stage
- [ ] 3.5 Add a multi-width slot per content identity so body-width, cell-width measurements and suppression states stop evicting each other (keyed by `(width, spacingState)`)
- [ ] 3.6 Early-out in `rebalanceBookmarkMarkers` when the document has no bookmark markers
- [ ] 3.7 Lift the guarded cached paragraph measurement into core so Vue and React call one implementation (Vue currently has no paragraph cache; `measureBlock` in `useDocxEditor.ts:119-123`)
- [ ] 3.8 Replace the two `JSON.stringify` calls in `selectionTracker`'s `contextsEqual` with a field-by-field comparison
- [ ] 3.9 Replace the `doc.forEach` paragraph-index walk in `selectionTracker` and `extractSelectionState` (`prosemirror/selectionState.ts:58-64`) with a position-based lookup that matches the old boundary semantics (oracle test across paragraph boundaries, including `to` at a next-paragraph offset)
- [ ] 3.10 Tests for 3.4/3.5: letter spacing, tab stops, inline list-marker width (no hanging indent), vertical alignment, character scaling, caps/hidden, default tab stop distinguish measurements; two widths / two suppression states reuse without eviction

## 4. Package-source decoupling

- [ ] 4.1 Pass a load-time `packageSource` (footnotes, endnotes, section settings, footnote column config, endnote number format) into `computeLayout` instead of reading the live Document model for body content
- [ ] 4.2 Refresh/re-derive `packageSource` from every Document-level edit path that bypasses the PM transaction loop: React/Vue page setup & margins (`usePageSetupControls`), footnote/endnote properties (`useImageActions.handleApplyFootnoteProperties`), header/footer save, watermark apply/remove; tests that a margin and endnote numFmt edit relayout
- [ ] 4.3 Coalesce the `onDocumentChanged` model rebuild to at most once per layout frame; keep the model current for on-demand `getDocument()` readers
- [ ] 4.4 Audit every `getDocument()` consumer (React props chain, Vue computeds, agent bridge, file IO) for correctness with the decoupled source
- [ ] 4.5 Acceptance test: typing performs no `fromProseDoc` rebuild during the layout pass; selection-only performs none; page setup / footnote properties still relayout
- [ ] 4.6 Document the `onChange` timing/identity semantics (per transaction vs per frame) in the changeset

## 5. Block identity and minimal incremental paint

- [ ] 5.1 Add a `blockIdentity` module: `paraId` for paragraphs, `WeakMap<PMNode, token>` for other blocks, `<scope>/<kind>:<token>#<occ>` key, deterministic fallback for `paraId === undefined`, `occ` disambiguation for duplicate paraIds
- [ ] 5.2 Add `pmStart`/`pmEnd` to `SectionBreakBlock` and anchor section breaks to their owning paragraph
- [ ] 5.3 Replace the 8 `nextBlockId()` conversion sites (`toFlowBlocks.ts:394,478,527,642,678,719,828,899`) with identity keys; keep `id` as a deprecated alias equal to the key
- [ ] 5.4 Switch `buildBlockLookup` and every `String(block.id)` painter site to the key; add a dev assertion for lookup misses; audit test/consumer selectors for special characters in `data-block-id` (`CSS.escape`/filter)
- [ ] 5.5 Replace position-derived SDT group ids (`sdt@${pos}` block, `sdt@${childPos}` inline) with the stable `WeakMap` group key; update `sdtBoundary.ts` to match by stable id instead of re-deriving from PM positions; switch `ContentControlWidgets.tsx` off `posFromGroupId`
- [ ] 5.6 Store `__pageRenderState` on the eager (<8-page) render path; drop `useVirtualization` from `canIncremental`; render newly grown pages eagerly when `!useVirtualization`; tear down/create observer + re-init render state when page count crosses the 8-page threshold in either direction
- [ ] 5.7 Close the `computeOptionsHash` gaps and split invalidation: body/global hash (watermark, page `columns`, theme content, `readOnly`/interactive, resolved comment revision, footnote per-page content revision, endnote content revision — O(1) keys, no stringify/full scan) vs HF hash (header/footer content revisions, HF distances, titlePg); HF-only change repaints header/footer regions keeping body fragment DOM; same-length endnote/text rewrite invalidates
- [ ] 5.8 Add source-content version token (block/convert node identity) + contextual-spacing state + SDT group id/attrs to the fragment signature and page fingerprint so same-geometry edits repaint
- [ ] 5.9 D5: incremental scroll-restore/caret correctness for small documents (snapshot only when page heights unchanged, else DOM-anchor fallback) + specs — lands in this stage since small-doc incremental goes live now
- [ ] 5.10 Tests: identical keys across an edit and for re-parsed footnote/HF content; unique keys with tables/text boxes/SDTs/duplicate paraId; small-doc second render reports incremental; incremental repaint skips unchanged pages; small-doc page growth renders new page eagerly; threshold crossing repaints correctly; page-setup/margin edit relayouts

## 6. Convert and measure memo

- [ ] 6.1 Add `layout-bridge/incremental/layoutMemo.ts` owned by the engine, threaded into `computeLayout`; engine reset entry point called on load/document swap
- [ ] 6.2 Memoise conversion per top-level PM node (`WeakMap<PMNode, ConvertEntry>`) with a context generation; materialise fresh positions **recursively**: block `pmStart/pmEnd`, every run `pmStart/pmEnd` (text/field/tab/image/lineBreak) and inline SDT widget `pos`, table cell block positions, text box inner block positions
- [ ] 6.3 Handle list numbering as a replayed side effect including `listSeenNumIds`/`listStartOverride` first-use semantics, recomputing `attrs.listMarker` (marker text/font/suffix) on a hit; numbered paragraphs opt out first (re-convert every pass) as fallback
- [ ] 6.4 Memoise measurement per entry identity with `(width, spacingState)` slots, stored only when no float zones are active
- [ ] 6.5 Prefix/suffix node-reference window for the changed block range; partial re-measure; bail rules: whole-pass bail only on first pass or a transaction window touching a section break / footnote-or-endnote reference; per-block bail only for blocks with active float zones; blocks below expired floats stay memo-eligible
- [ ] 6.6 Measure key includes contextual-spacing suppression state; neighbour-only edits invalidate the affected block's spacing state slots
- [ ] 6.7 Define precedence between the identity-keyed memo and the legacy string-keyed paragraph cache
- [ ] 6.8 Invalidation entry points: web-font `loadingdone` (React `useLayoutTriggers.ts:53` and Vue equivalent) resets memo + caches; theme/styles/default-font/default-tab-stop/doc `defaultTabStopTwips` attr bump generation; `readOnly` toggles paint signature (not memo); document swap replaces weakmaps
- [ ] 6.9 Document/decide table granularity: a table is one top-level node (edit one cell → whole table re-converts/re-measures in first release); record the cost and whether per-cell sub-memoisation is deferred
- [ ] 6.10 Differential oracle: memoised conversion/measurement deep-equals full conversion over the corpus (numbered lists included) and randomized edits; anchor-rebase oracle (insert above reused paragraph/table → all `data-pm-*` equal full render)
- [ ] 6.11 Tests: one-character edit re-converts one node and re-measures one paragraph; edit below a float re-measures one block; neighbour contextual-spacing change re-measures suppressed neighbour; list insert/delete renumbers correctly

## 7. Fragment-level patch and painter wins

- [ ] 7.1 Split `renderPage` into a page frame (shell, content wrapper, header/footer wrappers, borders) plus a fragment patch step; keep the eager and print paths on the same composition
- [ ] 7.2 Patch `.layout-page-content` fragments keyed by block key with a signature excluding absolute PM positions; fall back to subtree replacement for multi-column and float pages
- [ ] 7.3 Apply a PM-position delta derived from the cumulative mapping of all coalesced transactions since the last paint (or per-fragment `newFragment.pmStart − paintedFragment.pmStart`) to every `data-pm-*` anchor in patched body pages — run spans, links, comment/revision spans, table anchors (`data-pm-start/end`, `data-table-pm-start`, cell anchors), floating-image anchors, inline SDT `data-sdt-pos`; exclude header/footer DOM (separate PM docs); re-render endnote sheet via `syncEndnotesSection` (with new `endnoteRefPmPos`); run before `painter:painted`
- [ ] 7.4 Header/footer: build once per content signature, clone per page, patch `PAGE`/`NUMPAGES` field spans in place on page-count change; add a field-type hook (`data-field-type`) to `renderFieldRun` spans; update `PAGE` on pages whose number changed, not only appended pages
- [ ] 7.5 Line rendering: reuse one canvas context (tab-run gated), stopping per-line canvas creation and dead per-run measurement
- [ ] 7.6 Table rendering: create resize handles only in interactive mode; replace the per-row grid scan with an O(1) row index
- [ ] 7.7 Cache the paint-time float-zone paragraph re-measure with a position-independent key
- [ ] 7.8 Killer test: DOM after a sequence of incremental edits equals a fresh full render (normalized snapshot), including coalesced multi-edit frame, same-geometry edit, header edit keeping body DOM, page growth
- [ ] 7.9 Acceptance: caret-rect and anchor lookup parity after incremental edits (body vs HF scope); `comments-sidebar`, `toolbar-state`, `scenario-driven`, `line-spacing`, `formatting`, `text-editing` specs in React and Vue; scroll-restore/caret specs for small docs

## 8. Footnote memo and seeding

- [ ] 8.1 Memoise footnote content on the ordered footnote-reference id sequence (appearance order, deduped) + per-note content revision + column geometry + styles/theme identity + default tab stop + number format + noteKind — not absolute reference positions
- [ ] 8.2 Seed the stabilization loop's first pass with the previous converged reservations; always run a convergence check (never skip the loop wholesale); reuse content map when the key is unchanged
- [ ] 8.3 Distinguish sequence/membership change (added/removed/reordered → rebuild) from absolute-position shift (typing earlier → keep memo); never take the memo path when the previous run did not converge
- [ ] 8.4 Memoise endnote content symmetrically, keyed with its own number format
- [ ] 8.5 Tests: body edit reuses footnote content and converges in ≤2 passes; typing before a reference keeps content; footnote-reference insertion rebuilds; footnote body edit rebuilds only that note; number-format change rebuilds; body growth changing page breaks still re-checks reservations; seeded vs unseeded layout equality over the footnote corpus

## 9. Cross-cutting verification and release

- [ ] 9.1 Run `bun run typecheck`, `bun run check:parity-contract`, `bun run i18n:validate`, `bun run api:extract` for every stage that adds a public symbol or changes a public signature (`layoutDocument`, `stabilizeFootnoteLayout`, `renderPage`, `RenderPageOptions`, `PipelineTimings`)
- [ ] 9.2 Add changesets (patch unless a public API is added/changed, then minor) with exact published package names
- [ ] 9.3 Run the pagination e2e set after any change touching layout (`footnote-bottom-overflow`, `floating-table-pagination`, `empty-table-row-vmerge`, `section-inheritance`, `visual-regression`)
- [ ] 9.4 Record post-stage timings in `e2e/perf-baselines/` and confirm each stage's counters

## Workflow follow-up

- Archive this change with `openspec archive incremental-editor-perf` once all stages above are complete and the perf baselines reflect the post-change numbers.
