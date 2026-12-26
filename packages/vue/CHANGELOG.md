# @xcrong/docx-editor-vue

## 2.0.0

### Minor Changes

- 2c91b11: T28-02 (#85): converge Vue parity gaps core-first. The header/footer selection and caret overlay now resolves against the engaged (double-clicked) painted instance instead of guessing by viewport proximity, so editing a footer on a later page highlights that page's copy (previously painted page 1's, off-screen). `DocxEditorEngine.save()` no longer dispatches post-save tracker cleanup onto a view destroyed or superseded by a document load that landed mid-save (previously threw `null.matchesNode` inside prosemirror-view).
- e7ab267: Add the `onFontsLoaded` prop to the Vue editor, matching React. Fixes #197.
- c1d0eb8: Add the remaining React-parity props to the Vue editor: `onSave`, `onCopy`/`onCut`/`onPaste`, `loadingIndicator`, `placeholder`, `printOptions`, `showMarginGuides`, `marginGuideColor`, `comments`, `externalContent`, `agentPanel`, and the plugin surface (`pluginRenderedDomContext`, `pluginOverlays`, `pluginSidebarItems`). Every React `DocxEditorProps` member now exists on both adapters.
- e3238e4: Add `onRenderedDomContextReady` to `<DocxEditor>` — fires after each paint pass with a `RenderedDomContext` over the painted pages, matching React.
- 880ae02: Add the `rulerUnit` prop to the Vue editor so the page rulers can display centimetres, matching React.
- b574dec: Port the built-in template plugin to the Vue adapter using only core's plugin contract: new `templatePlugin` / `createPlugin` in `@xcrong/docx-editor-vue/plugin-api` (same PM state, sidebar items, and overlay semantics as React, rendered via `h()`), `VueSidebarItem` + `getSidebarItems` on the plugin type, and pixel-identical chip/highlight CSS. Adds a `?template=1` parity smoke spec covering tag detection on both adapters.

### Patch Changes

- 5282e2e: Fixed useAutoSave ignoring runtime option changes; callbacks, interval, maxAge, saveOnChange, and debounceDelay now stay live via AutoSaveManager.updateOptions. Fixes #142.
- 0464a1c: Move the Clear Formatting (format_clear) button to the end of the text formatting group in both adapters.
- 2eb6bb0: Point plugin-api barrels and internal callers directly at the core RenderedDomContext module; delete the adapter shim files.
- d1b6b7a: Replace hardcoded chrome colors with `--doc-*` tokens: the title-bar doc icon now uses stable `--doc-doc-icon-*` tokens, sidebar avatar/submit text uses `--doc-on-primary`, and the loading overlay scrim uses `--doc-overlay` (the unused `overlayOpacity` prop is kept for API compat). Fixes #148.
- 15afb74: fix: render endnote bodies in a document-end sheet with reference/body cross-navigation (fixes #89)

  `word/endnotes.xml` parsed fine but the layout chain never consumed endnotes, so note bodies appeared nowhere. Endnote references are now collected alongside footnote references and the referenced bodies render in a trailing sheet after the last page (mirroring the footnote body pipeline, not a new stack). Clicking a body marker scrolls to its note; clicking a note number jumps back to the reference. Fixes #89.

- 92b8ed0: Unify header/footer caret/selection resolution onto the shared `DomScope`-aware DOM walks (`getCaretPositionFromDom` / `getSelectionRectsFromDom` with `{ scope: 'hf', host }`), replacing the retired per-adapter `computeHfCaretRectFromView` / `computeHfSelectionRectsFromView` pair. Public surface: removes 3 `@public` helpers (`computeHfCaretRectFromView`, `computeHfSelectionRectsFromView`, `invalidateHfDomCache`) and adds 7 scoped finders (`findBodyParagraphs`, `findHfPmSpans`, `findHfEmptyRuns`, `findHfPmAnchors`, `findHfPmAnchor`, `findHfRanged`, `findHfParagraphs`, plus the `DomScope` / `DomScopeOptions` types). Caret heights are normalized to layout px on every HF fallback path (including `hfCaretFallback` at any zoom); hyperlink runs now resolve to the exact character boundary inside `<a>`-nested text. Defaulting to `patch`: the removed helpers were introduced for the unify-hf-editing workstream and never shipped in a stable release line — if the maintainer judges the removals breaking for adapter authors, please escalate this to `major` before merging.
- 52bbc3c: Internal hyperlinks (`w:hyperlink w:anchor`) now navigate to their bookmark in both adapters: clicking a `#bookmark` link scrolls the viewport to the bookmarked paragraph, and the HyperlinkPopup "go" action plus the context-menu "open link" item do the same instead of opening a blank tab. Unknown bookmarks are a silent no-op; external links are unchanged. Also fixes Vue clicks on painted links being swallowed by a selection-triggered relayout, which broke external-link popups there too. Fixes #88.
- f91cdbd: Remove dead toolbarUtils shim with zero importers; consumers import the highlight-color table from core instead.
- e9abd61: The tracked-changes review group (accept/reject/prev/next) now follows the comments sidebar: closing the sidebar hides it, reopening restores it. Viewing mode still hides it, and an explicit `showReviewControls` still wins.
- 86201f1: Hide the tracked-changes review toolbar group in viewing mode. The read-only mode no longer shows disabled accept/reject buttons; editing and suggesting modes are unchanged. Explicit showReviewControls still overrides. Fixes #104.
- 0310c20: Dual-adapter Playwright architecture + snapshot/bundle gates (T28-01, refs #84, refs #71). No runtime change. New gates, all red-capable and running in CI: the full `e2e/tests/parity/` suite (parametrized over `/react/` + `/vue/` with per-adapter failure screenshots) on every PR, a cross-adapter first-page pixel-diff, normalized Document round-trip digests (`bun run check:snapshot-parity`), gzip bundle-size parity for both adapter entries (`bun run check:parity-bundle-size`), and a matrix-freshness check for component changes. On-demand smoke usage is documented in CONTRIBUTING and the Vue README.
- f3a586f: T28-03 (refs #86, refs #71): Vue agent UI readiness is unchanged — the Vue chat surface (`AgentPanel`, chat log, composer, timeline, `useAgentBridge`) stays partial while six behavioral agent flows (tracked-change, comment threading, tool error, multi-step, streaming, byte-equal output) have no Vue parity specs yet, tracked by #368. Tooling-only release otherwise: pair-edit watch mode (`bun run dev:parity:watch`), a weekly a11y-parity cron, and an "AI assistant in 30 lines" snippet in the Vue README.
- 43d24db: fix: cursor navigation auto-scroll and cross-page split-paragraph selection (fixes #73)

  ArrowUp/Down now steps one painted visual line in Vue too (it previously fell back to document-offset stepping with no painted-line scrolling); drag-selecting to the viewport edge auto-scrolls without corrupting the selection when the pointer slides over a header, footer, or the native scrollbar; and the auto-scroll loop parks when the pointer leaves the edge zone. Fixes #73.

- b9c01ac: Deduplicate font-picker value parsing into a single core implementation with thin adapter re-exports.
- 3201d7e: Unify the cn() class merger into a single zero-dependency core implementation; adapters re-export it and react drops the clsx dependency.
- 9df319a: Vue image right-click menu no longer renders layout options through a disabled-placeholder path — all five wrap types are active menu items and picking the current one is a no-op.
- a627ace: Fix Vue sidebar comment cards stacking at the rail top with no anchor. The first layout read a still-null editor view so engine anchors came back empty, and the sidebar didn't re-resolve once anchors arrived. Fixes #109.
- 1e60aa2: Fix Vue comments sidebar overlapping the document. The rail was anchored to the scrolling viewport (`left: 50%` of the visible width) instead of the content-width wrapper the page centers in, so whenever the layout overflowed the viewport the rail drifted left over the text (React anchors to the content box, which is why only Vue overlapped). The rail and margin markers now live inside the content-width wrapper, use the shared `SIDEBAR_PAGE_GAP`, and sit above the narrow-overlay backdrop. Margin markers also anchor from engine positions, so resolved comments show markers like React.
- 32c8642: Route the Vue toolbar through the suggesting-tracked `commands/*` wrappers (fixes #127): `getCommands()` now overlays the extension manager's bare commands with the same wrapped factories React calls directly, so toolbar run/paragraph/table property edits in suggesting mode mint tracked revisions instead of editing properties in place. Closed-mode behavior is unchanged.
- Updated dependencies [da78957]
- Updated dependencies [5282e2e]
- Updated dependencies [fe7f2ed]
- Updated dependencies [4c5444e]
- Updated dependencies [d35cda4]
- Updated dependencies [d1b6b7a]
- Updated dependencies [550c053]
- Updated dependencies [15afb74]
- Updated dependencies [bd325ed]
- Updated dependencies [6f9c4fc]
- Updated dependencies [81b7241]
- Updated dependencies [1071128]
- Updated dependencies [d99c094]
- Updated dependencies [de98685]
- Updated dependencies [25602cd]
- Updated dependencies [5719d64]
- Updated dependencies [ac78b76]
- Updated dependencies [c93dc00]
- Updated dependencies [92b8ed0]
- Updated dependencies [6ce42a9]
- Updated dependencies [9a807d4]
- Updated dependencies [965bab8]
- Updated dependencies [7a0500e]
- Updated dependencies [492842e]
- Updated dependencies [0a5aed8]
- Updated dependencies [534dd69]
- Updated dependencies [8abdbc8]
- Updated dependencies [8b2780c]
- Updated dependencies [69d3b01]
- Updated dependencies [a476d2f]
- Updated dependencies [86c6970]
- Updated dependencies [52bbc3c]
- Updated dependencies [f2740e7]
- Updated dependencies [af9910f]
- Updated dependencies [d60463b]
- Updated dependencies [89b8d8e]
- Updated dependencies [f34973a]
- Updated dependencies [e9de902]
- Updated dependencies [d83d19a]
- Updated dependencies [efbe24b]
- Updated dependencies [ea943d8]
- Updated dependencies [2c91422]
- Updated dependencies [7ed722d]
- Updated dependencies [2e46929]
- Updated dependencies [e8f00e6]
- Updated dependencies [b0e03d2]
- Updated dependencies [ac0988c]
- Updated dependencies [5a0dbeb]
- Updated dependencies [a1b7837]
- Updated dependencies [2ba6d79]
- Updated dependencies [76a6bca]
- Updated dependencies [e1d2499]
- Updated dependencies [6318fd0]
- Updated dependencies [c682b3f]
- Updated dependencies [a22eae8]
- Updated dependencies [2f585e8]
- Updated dependencies [0282ec9]
- Updated dependencies [e61f2d7]
- Updated dependencies [793b48a]
- Updated dependencies [2c91b11]
- Updated dependencies [070be5b]
- Updated dependencies [43d24db]
- Updated dependencies [6406222]
- Updated dependencies [8ad9fdd]
- Updated dependencies [869d622]
- Updated dependencies [615523c]
- Updated dependencies [b9c01ac]
- Updated dependencies [321c4bf]
- Updated dependencies [06e8324]
- Updated dependencies [71a0e6f]
- Updated dependencies [8c7473d]
- Updated dependencies [b292648]
- Updated dependencies [9d71832]
- Updated dependencies [df72669]
- Updated dependencies [3201d7e]
- Updated dependencies [1e7c2b5]
- Updated dependencies [7daa4ea]
- Updated dependencies [bd4216b]
- Updated dependencies [71e0161]
- Updated dependencies [7758983]
- Updated dependencies [8310d63]
- Updated dependencies [bf6c406]
  - @xcrong/docx-editor-agents@2.0.0
  - @xcrong/docx-editor-core@2.0.0
  - @xcrong/docx-editor-i18n@2.0.0

## 1.10.3

### Patch Changes

- Updated dependencies [b5de1dc]
  - @xcrong/docx-editor-core@1.10.3
  - @xcrong/docx-editor-agents@1.10.3
  - @xcrong/docx-editor-i18n@1.10.3

## 1.10.2

### Patch Changes

- 7670214: Maintenance release. No public API changes.
  - Switch npm publishing from an `NPM_TOKEN` secret to **npm Trusted Publishing (OIDC)** — no long-lived token, packages are signed with provenance from GitHub Actions.
  - Add a `NOTICE` file crediting the upstream project (EigenPal Inc.) and documenting the fork; README links to it from a new License & Attribution section.

- Updated dependencies [7670214]
  - @xcrong/docx-editor-core@1.10.2
  - @xcrong/docx-editor-agents@1.10.2
  - @xcrong/docx-editor-i18n@1.10.2

## 1.10.1

### Patch Changes

- bf6f161: Republish all packages under the `@xcrong` npm scope (fork maintenance).

  The upstream `@eigenpal/*` packages are deprecated and the source repo was migrated away from the original maintainer, so this fork republishes under the `@xcrong` scope to keep a controlled, maintained release line. Package names change from `@eigenpal/*` to `@xcrong/*`; the public API is unchanged. Repository and homepage metadata now point at `github.com/xcrong/docx-editor`.

- f6ac7f4: Fix outline (and bookmark / find-replace) navigation silently no-op'ing on large documents (≥ the 8-page virtualization threshold). When the target heading sits on a page that virtualization has left as an empty shell, `scrollVisiblePositionIntoView` now uses layout geometry to find the page, scrolls its always-present shell into view so the IntersectionObserver populates it, then re-resolves the exact heading once paint settles — mirroring the React adapter's `usePagedScrollApi` geometric fallback. Previously the helper returned early when no painted element matched, so the scroll never happened. Closes #1032.
- Updated dependencies [bf6f161]
  - @xcrong/docx-editor-core@1.10.1
  - @xcrong/docx-editor-agents@1.10.1
  - @xcrong/docx-editor-i18n@1.10.1

## 1.10.0

### Patch Changes

- 53ede3c: Anchor the hidden ProseMirror caret to the painted caret so CJK IME candidate windows appear near the visible insertion point.
- Updated dependencies [00c015b]
- Updated dependencies [a631be1]
- Updated dependencies [7a03c16]
- Updated dependencies [c1871b5]
- Updated dependencies [18a686d]
- Updated dependencies [dc3d694]
- Updated dependencies [7a94b49]
- Updated dependencies [53ede3c]
- Updated dependencies [5e7120b]
  - @xcrong/docx-editor-core@1.10.0
  - @xcrong/docx-editor-agents@1.10.0
  - @xcrong/docx-editor-i18n@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [4b47daf]
- Updated dependencies [9144b69]
- Updated dependencies [826aa32]
- Updated dependencies [826aa32]
- Updated dependencies [12c1f87]
- Updated dependencies [7839ee9]
- Updated dependencies [826aa32]
- Updated dependencies [9454c9a]
- Updated dependencies [f61435b]
- Updated dependencies [28876a2]
  - @xcrong/docx-editor-core@1.9.0
  - @xcrong/docx-editor-i18n@1.9.0
  - @xcrong/docx-editor-agents@1.9.0

## 1.8.3

### Patch Changes

- Updated dependencies [88a7650]
- Updated dependencies [5ce3faa]
- Updated dependencies [5eb0a43]
- Updated dependencies [673e917]
- Updated dependencies [74e36ef]
- Updated dependencies [447d5b0]
  - @xcrong/docx-editor-core@1.8.3
  - @xcrong/docx-editor-agents@1.8.3
  - @xcrong/docx-editor-i18n@1.8.3

## 1.8.2

### Patch Changes

- 9022b42: Vue: Cut and Copy from the right-click context menu now work. The editor is focused before the clipboard command runs, so the selection is actually cut or copied, matching React.

  Fixes #929

- 9622082: Vue: clicking a heading in the document outline now scrolls the page to that heading, matching React.

  Fixes #930

- 7811a73: Fix caret size and table insert button position when the editor is zoomed. Both are painted inside the zoomed page container, so their geometry is now normalized by the zoom factor instead of being scaled twice.

  Fixes #928

- Updated dependencies [4f183b3]
- Updated dependencies [0c233db]
- Updated dependencies [7811a73]
  - @xcrong/docx-editor-core@1.8.2
  - @xcrong/docx-editor-agents@1.8.2
  - @xcrong/docx-editor-i18n@1.8.2

## 1.8.1

### Patch Changes

- Updated dependencies [6047f84]
  - @xcrong/docx-editor-core@1.8.1
  - @xcrong/docx-editor-agents@1.8.1
  - @xcrong/docx-editor-i18n@1.8.1

## 1.8.0

### Patch Changes

- Updated dependencies [274e45f]
- Updated dependencies [a1f4537]
- Updated dependencies [27740e1]
- Updated dependencies [114e83e]
  - @xcrong/docx-editor-agents@1.8.0
  - @xcrong/docx-editor-core@1.8.0
  - @xcrong/docx-editor-i18n@1.8.0

## 1.7.0

### Minor Changes

- c0923f7: Add `commentsSidebarOpen` and `onCommentsSidebarOpenChange` to `<DocxEditor>` for controlling the comments sidebar's visibility. When `commentsSidebarOpen` is set it becomes the source of truth; `onCommentsSidebarOpenChange` (React prop / Vue `comments-sidebar-open-change` event) fires whenever the editor wants to open or close it. Lets consumers that hide or replace the toolbar (`showToolbar={false}`) toggle the sidebar themselves, or open it programmatically. Omit both to keep the default self-managed behavior.
- 769f1f5: Add the `showHelpMenu` prop to the Vue editor (default `true`) to hide the Help menu in the menu bar, matching the React adapter.
- 78af476: Add `onOpen` and `showFileOpen` props so Vue consumers can route File > Open through their own import pipeline or hide the built-in Open action.

### Patch Changes

- 6be8146: Fix the document outline toggle button and outline panel overlapping the ruler in the Vue editor when the ruler is shown. Both now sit below the ruler row, matching React. Fixes #887
- 36a7414: Fix the Vue comments-sidebar toggle being stuck closed. The new `commentsSidebarOpen` prop is a Boolean, and Vue casts an absent Boolean prop to `false`, so the editor read it as controlled-closed and the toolbar button could never open the sidebar. It now defaults to `undefined` (uncontrolled), matching React.
- e740694: Fix the Vue editor layout shifting left and missing horizontal scroll on narrow viewports by enabling horizontal overflow on the pages viewport and enforcing minLayoutWidth.
- 421faf1: Support tracked changes (Suggesting mode) in headers and footers for both React and Vue components, including card positioning in the sidebar and command support.
- edd0bc2: Add themeable document-scrollbar CSS variables and apply the styled scrollbar to both React and Vue document scroll containers.
- 94b5816: Fix the Vue right-click context menu (and image menu / tooltips) rendering unstyled — transparent, with no border or shadow. They teleport into `<body>`, outside the editor's `.ep-root` where the `--doc-*` color tokens are defined, so every token resolved to empty. The teleported roots now re-apply the editor's `.ep-root` (and current light/dark theme) so the tokens resolve.
- Updated dependencies [ed04d10]
- Updated dependencies [35b5cee]
- Updated dependencies [186598a]
- Updated dependencies [2dedf30]
- Updated dependencies [dfd316f]
- Updated dependencies [6b1897a]
- Updated dependencies [8e95d60]
- Updated dependencies [f2c9f9f]
- Updated dependencies [fc95983]
- Updated dependencies [edd0bc2]
- Updated dependencies [d4a27d4]
  - @xcrong/docx-editor-core@1.7.0
  - @xcrong/docx-editor-agents@1.7.0
  - @xcrong/docx-editor-i18n@1.7.0

## 1.6.2

### Patch Changes

- 768b10e: Redesign the document outline toggle as a filled circular button in the left gutter (instead of a bare icon), tighten the outline panel's indentation, and keep the toggle and panel clear of the vertical ruler and of landscape pages.
- 0ac0a4f: Localize the document outline toggle button's tooltip and label so they follow the editor's `i18n` prop instead of always showing English.
- Updated dependencies [a8bce7a]
- Updated dependencies [768b10e]
  - @xcrong/docx-editor-core@1.6.2
  - @xcrong/docx-editor-agents@1.6.2
  - @xcrong/docx-editor-i18n@1.6.2

## 1.6.1

### Patch Changes

- Updated dependencies [7c1d1ff]
- Updated dependencies [c25ba18]
- Updated dependencies [26a048f]
- Updated dependencies [74ae87d]
- Updated dependencies [a89af59]
- Updated dependencies [6550426]
- Updated dependencies [4a75c5e]
  - @xcrong/docx-editor-agents@1.6.1
  - @xcrong/docx-editor-i18n@1.6.1
  - @xcrong/docx-editor-core@1.6.1

## 1.6.0

### Minor Changes

- 5509418: Add a `colorMode` prop (`'light' | 'dark' | 'system'`) for native dark mode. Dark mode re-themes the editor chrome through the shared design tokens and renders the document canvas like Word's dark view: a dark page with light text where authored colours are lightness-inverted (hue preserved) for legibility. It is a display transform only; the saved DOCX is unchanged. `'system'` follows the OS `prefers-color-scheme`.

### Patch Changes

- 3a4a03f: Fix toolbar dropdowns closing when you scroll inside them. Scrolling the font size picker's preset list now keeps the dropdown open instead of dismissing it. Fixes #808.
- bbda628: Apply selected font picker options by their primary family name so CSS fallback stacks like Lato, sans-serif do not get stored as document font names.
- 7fe09f0: Share the paragraph-style-picker preview logic between the React and Vue toolbars. The filter/sort and per-style preview CSS now live once in `@xcrong/docx-editor-core/utils/stylePreview` (`resolveParagraphStyleOptions` + `getStylePreviewProps`), which both adapters call, so the style dropdown can no longer drift between them. Also fixes a Vue toolbar bug where typing a font size and then clicking a preset could re-commit the typed value over the preset.
- 7fe09f0: Align the React and Vue toolbar controls. The Vue font-size control is now an editable, clearly-bordered input box (matching React) instead of a plain button, and React's zoom control is now a − / + stepper around the level dropdown (matching Vue), so both adapters present the same editable zoom and font-size controls.
- 7fe09f0: Unify the editor UI colors onto one CSS-variable token palette. The canonical chrome stylesheet now lives in `@xcrong/docx-editor-core` (`packages/core/src/styles/editor.css`) and both adapters import it, so React and Vue can never drift. Component styles reference `--doc-*` tokens instead of hardcoded colors, and the shadcn HSL tokens are aligned to the same palette and support opacity modifiers. A commented `.ep-root.dark` scaffold is included as the structure for a future dark theme (no dark values are shipped yet — adding the `dark` class has no visual effect until they are filled in). Light-mode appearance is unchanged apart from minor consolidation of near-duplicate grays/blues. As part of this, the Vue full-screen loading overlay now uses the same dark backdrop with light text as React (previously a light backdrop), and the Vue editing-mode chip and toolbar dropdown elevation share React's hover/shadow tokens. The Vue toolbar buttons, dropdown triggers, menu items, and steppers now reference the same shadcn `foreground`/`muted-foreground`/`muted`/`border` tokens React uses (previously the `--doc-*` family), so the toolbar matches React in both light and dark mode; the dropdown triggers also render at React's normal weight (they previously looked bold), and the selected menu item uses React's grey highlight instead of an indigo tint.
- b8011f8: Focus the Vue editor on load so you can start typing immediately, without first clicking into the page. Matches the React adapter.
- 7fe09f0: More React parity for the Vue editor: clicking the empty sidebar background now collapses an expanded comment/tracked-change card (it previously stayed open); the zoom control offers the same 50%–200% range and presets as React (was 25%–400%); and the toolbar dropdown triggers expose `aria-haspopup`/`aria-expanded` for screen readers.
- 7fe09f0: Ship Tailwind utility classes in the Vue package's `styles.css`. The Vue build now runs Tailwind (via its own `tailwind.config.js` + PostCSS), so utility classes used by components like `Button` and `Toolbar` are styled out of the box for consumers who import `@xcrong/docx-editor-vue/styles.css`, without needing their own Tailwind config. Fixes #594.
- 7fe09f0: The Vue toolbar's paragraph-style picker now reflects the loaded document's real styles (names and order) instead of a fixed preset list, matching React's behaviour (e.g. it shows the document's "Normal" style name). Falls back to the built-in presets when a document has no styles. Also aligns the toolbar's font-size box border and active-button colour exactly with React.
- 7fe09f0: Bring the Vue toolbar's visual styling closer to React: toolbar controls now use the inherited system font (instead of the browser default Arial), the dropdown menus match React's border/radius/shadow, and the style-picker dropdown no longer balloons in width (the per-style preview is applied to an inner span and the menu is width-capped). Also extracts the font-size and style-option logic into composables to keep Toolbar.vue maintainable.
- 7fe09f0: Polish the Vue toolbar and comment cards to match React. The toolbar font-size box is now correctly editable (typing commits on Enter/blur; +/− and arrow steppers no longer revert; the preset dropdown opens positioned), is the same height as React's, and steps by 1 beyond the preset list; the style-picker dropdown previews match React's sizes/weights and the menu is the same compact width instead of ballooning. Comment and tracked-change cards now use the shared near-white card color and drop shadow (new `--doc-card`/`--doc-card-shadow` tokens, sourced once in core) in both collapsed and expanded states, instead of a blue tint and a divergent shadow, matching React.

  Further menu and submenu parity with React: the top menu bar (File/Format/Insert/Help) items and triggers use full-strength text instead of muted grey, with matching shortcut hints and submenu borders; the style dropdown no longer clips its last entries; font-picker group labels render Title Case; the alignment control is now a horizontal icon strip with a blue active state (matching React's AlignmentButtons) instead of a vertical labeled menu; and the comments sidebar width matches React (340px).

- Updated dependencies [a6a2dd0]
- Updated dependencies [931931a]
- Updated dependencies [fa3383b]
- Updated dependencies [32c5382]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
- Updated dependencies [f50a3c7]
- Updated dependencies [7fe09f0]
  - @xcrong/docx-editor-agents@1.6.0
  - @xcrong/docx-editor-core@1.6.0
  - @xcrong/docx-editor-i18n@1.6.0

## 1.5.0

### Minor Changes

- 19a25eb: Add `scrollToCommentId`, `scrollToChangeId`, and `highlightRange` methods to `DocxEditorRef` on both the React and Vue adapters, for revealing a location in the editor. Each scrolls the comment, tracked change, or position range into view and selects it so the selection overlay highlights the spot. `scrollToCommentId` and `scrollToChangeId` return `false` when the id no longer resolves, so callers can surface a "location no longer exists" affordance instead of silently doing nothing.

### Patch Changes

- ab38192: Support clickable inline Word checkbox content controls
- 37f79ad: Fix the Vue image selection frame being shifted right (misaligned) on platforms with classic scrollbars. The overlay now accounts for the inline-start scrollbar gutter reserved by `scrollbar-gutter: stable both-edges`.
- 5cdfa5c: Vue: fix the image selection frame appearing shifted off the image. Selecting an image right after a document loads measured the frame one frame before the page finished re-centering, stranding it to the side; the overlay now re-anchors across the layout settle (and across zoom transitions) so the frame keeps wrapping the image tightly. It also re-anchors when the comments sidebar slides the page sideways while an image stays selected, which previously left the frame stranded to the side until the next scroll.

  Fixes #764

- 5cdfa5c: Vue: insert images directly from Insert > Image like React — the OS file picker opens and the image is placed inline, fitted to the page width, with no intermediate dialog. This also fixes a tall empty gap that appeared below an inserted image wider than the page column. The read-file-fit-and-insert flow now lives in core (`insertImageFromFile`), so React and Vue share one code path and behave identically.
- d090d08: Fix Vue: replying to a tracked change now threads the reply under that suggestion instead of creating a top-level comment, and the sidebar re-stacks cards when one expands so an expanded card no longer overlaps the next. Fixes #773.
- Updated dependencies [7d02ec1]
- Updated dependencies [04130ef]
- Updated dependencies [ab38192]
- Updated dependencies [5cdfa5c]
- Updated dependencies [335ad6c]
- Updated dependencies [c5a4b1e]
- Updated dependencies [c4fd221]
- Updated dependencies [ca005c5]
- Updated dependencies [7d6daeb]
- Updated dependencies [5cdfa5c]
- Updated dependencies [44161e5]
  - @xcrong/docx-editor-core@1.5.0
  - @xcrong/docx-editor-agents@1.5.0
  - @xcrong/docx-editor-i18n@1.5.0

## 1.4.0

### Minor Changes

- 1ab8b30: Image resize: drag a corner handle to scale (keeping aspect ratio) or an edge handle to stretch one side (width or height) and deliberately change the aspect ratio. Selection handles are now Word-style white dots. Inserted images keep their aspect ratio — a wide image dropped into a table cell or a narrow column now scales down to fit while staying in proportion, instead of squashing or overflowing the page. Fixes #266.

### Patch Changes

- 3d36236: Fix Vue `getDocument()` returning paragraphs without their `paraId`s until the first edit. The host Document cache is now synced with the ids assigned at load (#738), so `getDocument()` exposes them immediately. Fixes #746.
- 92690d6: Fix the Vue formatting toolbar not applying to a header or footer while editing it. Bold, italic, font, size, color, paragraph style, and clear-formatting now target the header/footer being edited instead of the document body. Fixes #749.
- Updated dependencies [28a521a]
- Updated dependencies [1ab8b30]
  - @xcrong/docx-editor-core@1.4.0
  - @xcrong/docx-editor-agents@1.4.0
  - @xcrong/docx-editor-i18n@1.4.0

## 1.3.3

### Patch Changes

- bd704e2: Assign every paragraph a stable id when a document is opened, so block ids and `getSelectionInfo().paraId` work before the first edit. Previously a document without `w14:paraId` had null ids until you typed or added a comment. Fixes #738.
- bf42c14: Fix the Vue editor's text caret disappearing or jumping to the wrong place while typing. The caret/selection overlay now repaints through the layout gate (after the page repaints) instead of synchronously against stale DOM, so the caret stays visible and follows the insertion point. Fixes #736.
- Updated dependencies [bf748c0]
- Updated dependencies [15d4f39]
- Updated dependencies [06fa96b]
- Updated dependencies [bd704e2]
- Updated dependencies [30df527]
  - @xcrong/docx-editor-core@1.3.3
  - @xcrong/docx-editor-agents@1.3.3
  - @xcrong/docx-editor-i18n@1.3.3

## 1.3.2

### Patch Changes

- b05e9cf: Add the `author` prop to the Vue editor, matching React. Comments and tracked changes created through the UI now use the supplied author name instead of always being attributed to "User". Fixes #720.
- 1c254e8: Add React-parity callback props to the Vue editor: `onChange`, `onError`, `onSelectionChange`, `onEditorViewReady`, and the comment lifecycle callbacks `onCommentAdd`, `onCommentResolve`, `onCommentDelete`, `onCommentReply`, and `onCommentsChange`. Hosts can now observe document, selection, and comment changes via props alongside the existing Vue events. Part of #720.
- 6228132: Vue toolbar tooltips and the right-click text context menu now follow the active i18n locale instead of always rendering English. Shortcut-bearing buttons (bold, italic, underline, insert link, super/subscript, image properties) and every context-menu item (cut, copy, paste, delete, select all, table and image actions) route through `t()`.
- Updated dependencies [3bd7bf7]
- Updated dependencies [0ded2a1]
- Updated dependencies [58e3a7e]
  - @xcrong/docx-editor-core@1.3.2
  - @xcrong/docx-editor-agents@1.3.2
  - @xcrong/docx-editor-i18n@1.3.2

## 1.3.1

### Patch Changes

- 3fe9c57: Share the layout pipeline across the React and Vue adapters. The Vue editor now renders multi-column section layouts with correct per-section column widths, coalesces a burst of keystrokes into one layout pass per frame, and no longer scrolls the page when you edit. React behavior is unchanged.
- d100115: Fix blank render on documents whose header contains a page-anchored letterhead. The body now clears the header/footer based on in-flow content only, so anchored shapes and text boxes (which Word positions on the page) no longer push the body off the page. Fixes #705.
- 66cf3a8: Share the React/Vue editor orchestration through core so both adapters stay in lockstep. Vue gains three behaviors it was missing: multi-cell selection highlighting, drag-to-edge auto-scroll while selecting, and correct comment/tracked-change ID allocation (IDs are no longer reused after a delete and no longer collide across the comment/revision space). Vue selection rectangles now also cover tab stops and hyperlink text. No public API changes.
- Updated dependencies [3fe9c57]
- Updated dependencies [d100115]
- Updated dependencies [db75f4f]
- Updated dependencies [66cf3a8]
  - @xcrong/docx-editor-core@1.3.1
  - @xcrong/docx-editor-agents@1.3.1
  - @xcrong/docx-editor-i18n@1.3.1

## 1.3.0

### Minor Changes

- 0f3eb97: Add the Insert → Watermark dialog to the Vue editor. The Vue adapter could already render and round-trip watermarks from opened documents; now you can also add, edit, or remove text and picture watermarks from the UI, with the change participating in undo/redo.

### Patch Changes

- 928593b: Vue: show the hyperlink popup when clicking a link in a header or footer. The click handler now resolves against the active header/footer editor (matching the body and React behavior) instead of the body, and no longer ignores links whose URL is empty.

  Fixes #692

- 6dc5b50: Vue: fix the image selection frame being offset from the image at zoom levels other than 100%. The overlay lives in the unscaled scroll viewport, so it now positions at post-scale pixels and scales its border/handles with the zoom factor, wrapping the image tightly. It also re-anchors when the zoom transition settles.

  Fixes #695

- 98ae3e5: Vue: fix the text selection highlight and caret drifting away from the text at zoom levels other than 100%. The overlay rects are painted into the scaled pages container, so they are now divided by the zoom factor to land on the selected text.

  Fixes #693

- 9c8068f: Fix the Vue "Add comment" card overlapping existing comment and tracked-change cards in the sidebar. The add-comment input now flows through the same collision-avoidance pass as every other card, so it claims its slot and neighbouring cards stack below it. Fixes #669
- cab7424: Fix the Vue header/footer "Remove" button doing nothing. Removing a header or footer now drops the part from the package and strips its section references, so it stops rendering on the page (matching React). Fixes #686
- f3d6861: Fix text selection not showing in Vue headers and footers. Selecting text while editing a header or footer now paints the highlight (the body overlay was suppressed in HF mode but the HF rects were never drawn), and double/triple-click word and paragraph selection resolves against the header/footer text instead of a body run at the same position. On multi-page documents, the caret and selection now render on the header/footer instance being edited rather than always on page one's copy. Fixes #691
- 06aea12: Vue: keep the image selection frame on the image when it moves to another page or is resized, instead of stranding it at the old position.
- 127985a: Fix the Vue horizontal ruler indent handles not tracking the active paragraph. The ruler now reads the selection's left/right/first-line/hanging indents and tab stops (like React) and moves the handles to match. Also stop showing an extra first-line-indent marker at the left margin. Fixes #685
- Updated dependencies [15966fc]
- Updated dependencies [2003cec]
- Updated dependencies [5e51a9b]
- Updated dependencies [cb5f622]
- Updated dependencies [1be9cf5]
- Updated dependencies [5fcca3b]
- Updated dependencies [f73706e]
- Updated dependencies [0d5beed]
- Updated dependencies [5b38696]
- Updated dependencies [15966fc]
- Updated dependencies [f3d6861]
- Updated dependencies [0f3eb97]
- Updated dependencies [eaa6f7f]
  - @xcrong/docx-editor-core@1.3.0
  - @xcrong/docx-editor-agents@1.3.0
  - @xcrong/docx-editor-i18n@1.3.0

## 1.2.1

### Patch Changes

- Updated dependencies [a0adf60]
- Updated dependencies [1c2b098]
  - @xcrong/docx-editor-agents@1.2.1
  - @xcrong/docx-editor-core@1.2.1
  - @xcrong/docx-editor-i18n@1.2.1

## 1.2.0

### Minor Changes

- 362a65f: Make block-level content controls (`w:sdt`) editable. Block structured document tags wrapping paragraphs or tables now convert to a dedicated ProseMirror node, so their content stays editable and the control survives the full edit cycle (previously it round-tripped on save but was flattened in the editor). The control boundary is drawn around its content in the paged view, and the region remains addressable by its tag/alias.
- d791e05: Add content-control (SDT) methods to the editor ref. `getContentControls` lists block controls in the live document (filtered by tag/alias/id/type) with their text and position; `scrollToContentControl` brings one into view; `setContentControlContent` fills a control by tag (as a normal undoable edit); `removeContentControl` deletes or unwraps one. Locked controls are refused unless forced. Paired across the React and Vue adapters.
- a60ed77: Add typed value setters for content controls. `setContentControlValue` (headless) and the `setContentControlValue` editor-ref method (React + Vue) set a dropdown selection, toggle a checkbox, or set a date by tag, updating both the visible content and the structured `w:sdtPr` state (dropdown `w:lastValue`, `w14:checked`, `w:date`'s `w:fullDate`). Validates the value against the control type and list items.
- a60ed77: Support repeating sections (`w15:repeatingSection`) with add/remove, matching Word. `addRepeatingSectionItem`/`removeRepeatingSectionItem` (headless) clone an item with fresh unique ids or drop one (keeping at least one); the editor renders ＋/✕ affordances on each repeating item in React and Vue. Items round-trip losslessly.

### Patch Changes

- Updated dependencies [362a65f]
- Updated dependencies [e30c763]
- Updated dependencies [d791e05]
- Updated dependencies [d791e05]
- Updated dependencies [a60ed77]
- Updated dependencies [bc67374]
- Updated dependencies [a60ed77]
  - @xcrong/docx-editor-core@1.2.0
  - @xcrong/docx-editor-agents@1.2.0
  - @xcrong/docx-editor-i18n@1.2.0

## 1.1.0

### Minor Changes

- 9d7138e: Add a `fonts` prop on `<DocxEditor>` for declarative custom-font registration — each entry injects an `@font-face` from the URL you provide, and entries sharing a `family` register different weights. Also exposes `loadFontFromUrl`, `loadFontDefinitions`, and the `FontDefinition` type from `@xcrong/docx-editor-core/utils`. Fixes #620.
- 9d7138e: Font-load failures now route through the React `onError` prop and the Vue `error` event instead of the console, so you can forward them to your own error tracker; with no subscriber attached they fall back to `console.warn`. Adds `onFontError(callback)` to `@xcrong/docx-editor-core/utils` for non-adapter hosts.
- 42ea72d: Track structural edits as OOXML revisions in suggesting mode. Paragraph-break insert/delete, paragraph-property changes, and table row/cell insert/delete/merge are now recorded, round-tripped through DOCX, and shown in the tracked-changes sidebar (React and Vue, localized). Adds `acceptChangeById(id)` / `rejectChangeById(id)`, and `acceptAllChanges` / `rejectAllChanges` now resolve every revision type rather than inline marks only. Fixes #614.

### Patch Changes

- Updated dependencies [14fe4f2]
- Updated dependencies [9d7138e]
- Updated dependencies [7e77654]
- Updated dependencies [bf11ee8]
- Updated dependencies [30c1931]
- Updated dependencies [9d7138e]
- Updated dependencies [7a91813]
- Updated dependencies [a7f9ac5]
- Updated dependencies [42ea72d]
- Updated dependencies [ebb85a5]
- Updated dependencies [137d5de]
- Updated dependencies [e5e0997]
  - @xcrong/docx-editor-i18n@1.1.0
  - @xcrong/docx-editor-core@1.1.0
  - @xcrong/docx-editor-agents@1.1.0

## 1.0.3

### Patch Changes

- 6d56181: Vue now renders documents with stacked floating objects identically to React. Previously, the Vue composable ran a simplified measurement pipeline without floating-zone awareness, so anchored images / floating textboxes / floating tables would not push body text below them in Vue. The float-extraction and per-block orchestration is now shared from `@xcrong/docx-editor-core/layout-bridge` (`measureBlocksWithFloats`); both adapters call it with their own per-block measure callback.
- Updated dependencies [24b31a4]
- Updated dependencies [ec36a50]
- Updated dependencies [143c31e]
- Updated dependencies [d91357e]
- Updated dependencies [bdd7f50]
- Updated dependencies [6d56181]
- Updated dependencies [e80093d]
  - @xcrong/docx-editor-core@1.0.3
  - @xcrong/docx-editor-agents@1.0.3
  - @xcrong/docx-editor-i18n@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies [4e73af5]
  - @xcrong/docx-editor-core@1.0.2
  - @xcrong/docx-editor-agents@1.0.2
  - @xcrong/docx-editor-i18n@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [8d60d65]
- Updated dependencies [7806b78]
- Updated dependencies [a193caa]
- Updated dependencies [fe4cb94]
  - @xcrong/docx-editor-core@1.0.1
  - @xcrong/docx-editor-i18n@1.0.1
  - @xcrong/docx-editor-agents@1.0.1

## 1.0.0

### Major Changes

- 6272b32: # 1.0.0

  First multi-package, multi-framework release. The monolithic `@xcrong/docx-js-editor` is split into a framework-agnostic core and per-framework adapters, Vue 3 ships as a first-class adapter alongside React, and the license moves to Apache 2.0 across all packages.

  ## Package restructure (breaking)

  | Old import                               | New import                              |
  | ---------------------------------------- | --------------------------------------- |
  | `@xcrong/docx-js-editor`                 | `@xcrong/docx-editor-react`             |
  | `@xcrong/docx-js-editor/react`           | `@xcrong/docx-editor-react`             |
  | `@xcrong/docx-editor-react/core`         | `@xcrong/docx-editor-core`              |
  | `@xcrong/docx-editor-react/headless`     | `@xcrong/docx-editor-core/headless`     |
  | `@xcrong/docx-editor-react/core-plugins` | `@xcrong/docx-editor-core/core-plugins` |
  | `@xcrong/docx-editor-react/mcp`          | `@xcrong/docx-editor-agents/mcp`        |
  | `@xcrong/docx-editor-react/i18n/*.json`  | `@xcrong/docx-editor-i18n/*.json`       |

  The old `@xcrong/docx-js-editor` package stays on 0.x for legacy maintenance — no 1.x compatibility shim ships. Framework-agnostic utilities (e.g. `createEmptyDocument`) move to core:

  ```diff
  - import { DocxEditor, createEmptyDocument } from '@xcrong/docx-js-editor';
  + import { DocxEditor } from '@xcrong/docx-editor-react';
  + import { createEmptyDocument } from '@xcrong/docx-editor-core';
  ```

  ## Vue 3 adapter (`@xcrong/docx-editor-vue`)

  The Vue package becomes a real adapter (previously a stub). Public API mirrors React:
  - `<DocxEditor>` with matching prop surface
  - `useDocxEditor` composable + `renderAsync` for the Node.js path
  - `/ui`, `/composables`, `/dialogs`, `/plugin-api`, `/styles` subpaths

  Parity gates cover insert-table, find/replace, page-setup, context menus, image overlay (resize/move/rotate/aspect-locked corners, dimension tooltip), advanced cell/row options (margins, height rule, text direction, no-wrap), menu-bar icons + shortcuts + carets, toolbar pickers, and the agent UI surface.

  ## Shared i18n package (`@xcrong/docx-editor-i18n`)

  Locale strings move out of `@xcrong/docx-editor-react` into a dedicated package consumed by both adapters from a single source.

  ```diff
  - import de from '@xcrong/docx-editor-react/i18n/de.json';
  + import de from '@xcrong/docx-editor-i18n/de.json';
  ```

  The `defaultLocale` value (English) is still re-exported from the adapter packages, unchanged.

  ## Agent UI relocation (breaking)

  `AgentPanel`, `AgentChatLog`, `AgentComposer`, `AgentSuggestionChip`, `AgentTimeline` no longer ship from `@xcrong/docx-editor-react`. They live at:
  - `@xcrong/docx-editor-agents/react` — React components + `useAgentChat`
  - `@xcrong/docx-editor-agents/vue` — Vue 3 twins, plus `AIContextMenu` and `AIResponsePreview`
  - `@xcrong/docx-editor-agents/ai-sdk/react` / `/ai-sdk/vue` — `@ai-sdk/*` adapters
  - `@xcrong/docx-editor-agents/bridge` — React-free `createEditorBridge`, `agentTools`, `executeToolCall`, `getToolSchemas`, `createReviewerBridge`. Safe for headless / Vue / Node.

  ```diff
  - import { AgentPanel, AgentChatLog } from '@xcrong/docx-editor-react';
  + import { AgentPanel, AgentChatLog } from '@xcrong/docx-editor-agents/react';
  ```

  The agent components no longer call `useTranslation` directly — pass localized `*Label` props instead. `<DocxEditor>`'s built-in agent panel slot still forwards localized strings automatically.

  Accessibility polish on the agent surface: keyboard-operable resize handle, Escape-dismissable context menu, live-region chat log, WCAG AA contrast on response previews.

  ## Toolbar naming unified (breaking)

  The standalone formatting bar is `Toolbar` on both adapters. The old "classic" single-row `Toolbar` (with File/Format/Insert menus baked in) is removed — compose `EditorToolbar.MenuBar` + `EditorToolbar.Toolbar` for that layout.

  | Old (React)                    | New (React + Vue)       |
  | ------------------------------ | ----------------------- |
  | `FormattingBar`                | `Toolbar`               |
  | Classic `Toolbar` (with menus) | `EditorToolbar`         |
  | `EditorToolbar.FormattingBar`  | `EditorToolbar.Toolbar` |

  Vue: `BasicToolbar` / `FormattingBar` aliases removed; `EditorToolbar`'s `formatting-bar` slot is now `toolbar`. Vue's table border-color and cell-fill pickers now use the advanced color picker matching React. Vue `MenuDropdown`'s `showChevron` default flips from `true` to `false` — pass `:show-chevron="true"` explicitly to keep the caret.

  ## `showPrintButton` prop removed (breaking)

  Removed from `<DocxEditor>` and `<Toolbar>` on both adapters; the Vue `<Toolbar>` `print` event is gone with it. `onPrint` callback stays.

  ```diff
  - <DocxEditor showPrintButton onPrint={handlePrint} />
  + <DocxEditor onPrint={handlePrint} />
  ```

  To hide File > Print, omit `onPrint`. Programmatic print still works via `ref.current.print()` / `editorRef.value.print()`.

  ## License moves to Apache 2.0

  All published packages relicense to Apache 2.0. Notably: `@xcrong/docx-editor-agents` was AGPL-3.0-or-later — the relicense lifts copyleft obligations on agent embedders.

### Patch Changes

- 0187af2: Emit consumer-friendly JSON docs at `docs/json/<pkg-slug>/<subpath>.json` for every `@public` export across the published packages. Companion to the existing `etc/<slug>.api.md` snapshots — same source of truth (API Extractor), different output shape: instead of human-readable Markdown, the JSON is structured for a docs site to render any layout it wants. Includes per-export source-link URLs into the GitHub source tree, type-reference canonical IDs for cross-page linking, and TSDoc summaries/remarks/examples parsed out of the source.

  New tooling: `bun run docs:json` regenerates, `bun run docs:check` (in CI) fails on drift. Contract documented in `CLAUDE.md` under `### Docs JSON`. No runtime change to any published package.

- 348fa6b: API Extractor snapshots for the 6 published subpaths of `@xcrong/docx-editor-react` (root, `/ui`, `/hooks`, `/dialogs`, `/plugin-api`, `/styles`) and `@xcrong/docx-editor-vue` (root, `/ui`, `/composables`, `/dialogs`, `/plugin-api`, `/styles`). CI now fails on undocumented public-surface drift via `bun run api:check`.

  Adds `etc/parity.contract.json` — the cross-adapter parity contract listing which `DocxEditorProps` fields and `DocxEditorRef` members are paired between React and Vue, which are deliberately deferred in Vue, and which are Vue-exclusive. `bun run check:parity-contract` (also gated in CI) parses both snapshots and fails on any drift the contract doesn't acknowledge. Adding a new prop or ref method to either adapter forces an explicit classification in the contract.

  Vue composables now declare named `Use*Return` interfaces (`UseClipboardReturn`, `UseFindReplaceReturn`, `UseSelectionHighlightReturn`, `UseTableSelectionReturn`, `UseHistoryReturn`, `UseTableResizeReturn`, `UseDragAutoScrollReturn`, `UseVisualLineNavigationReturn`, `UseDocxEditorReturn`). Before this change the composables returned anonymous object literals that recursively expanded core's internal types in the published `.d.ts`, inflating `etc/composables.api.md` to 3,526 lines and locking core's internal `Run`/`Comment` shape into Vue's public contract. Named returns drop the snapshot to ~450 lines and decouple Vue's surface from core's internals.

  Vue's `useTableSelection` no longer exposes `manager: TableSelectionManager` in its return — it was unused by any internal consumer and leaked core's `TableSelectionManager` class as part of Vue's public surface.

  Side effect for `@xcrong/docx-editor-vue`: the build no longer writes workspace-relative source paths (e.g. `../../core/src/core.ts`) into published declarations. Those paths were valid in this repo but unresolvable once installed from npm; setting `pathsToAliases: false` on the dts plugin keeps the package names (`@xcrong/docx-editor-core`, `@xcrong/docx-editor-i18n`) intact in `dist/*.d.ts`.

  No runtime change for either package.

- 2e6398a: Drop framework-prefixed names from Vue's public surface — the package name already encodes the framework, so `Vue`-prefixed identifiers are redundant in consumer code.

  Renames `VueRenderAsyncOptions` → `RenderAsyncOptions` in `packages/vue/src/renderAsync.ts`. The previous compat alias (`VueRenderAsyncOptions as RenderAsyncOptions`) is dropped — `RenderAsyncOptions` is now the only exported name. Matches React's `RenderAsyncOptions` 1:1.

  Adds `EditorPlugin` as a type alias for `VueEditorPlugin` in `packages/vue/src/plugin-api/types.ts`, mirroring React's `EditorPlugin` / `ReactEditorPlugin` pair. Consumers writing `import { EditorPlugin } from '@xcrong/docx-editor-vue/plugin-api'` now resolve. `VueEditorPlugin` stays exported for callers who want the framework-explicit name.

  No runtime change.

- Updated dependencies [6272b32]
- Updated dependencies [c5125ff]
- Updated dependencies [76093f9]
- Updated dependencies [c5125ff]
- Updated dependencies [348fa6b]
- Updated dependencies [0187af2]
- Updated dependencies [6b8f1fb]
- Updated dependencies [61983ca]
- Updated dependencies [f7b8dc7]
- Updated dependencies [b2230a3]
- Updated dependencies [8836214]
  - @xcrong/docx-editor-core@1.0.0
  - @xcrong/docx-editor-agents@1.0.0
  - @xcrong/docx-editor-i18n@1.0.0
