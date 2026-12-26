/**
 * useDocxEditor — Vue composable for the DOCX editor lifecycle.
 *
 * Manages: DOCX parsing → ProseMirror state → layout pipeline → DOM painting.
 * This is the Vue equivalent of PagedEditor + HiddenProseMirror from the React package.
 */

import {
  computed,
  ref,
  onBeforeUnmount,
  shallowRef,
  unref,
  watch,
  type MaybeRef,
  type Ref,
  type ShallowRef,
} from 'vue';
import { EditorState, type Transaction, type Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';

// Core imports — these all resolve through Vite aliases to packages/core/src/
import {
  getRenderableDocumentFonts,
  getEmbeddedFontFamilies,
  resetDocumentFonts,
} from '@xcrong/docx-editor-core/utils';
import type { FontOption } from '@xcrong/docx-editor-core/utils/fontOptions';
import { proseDocToBlocks } from '@xcrong/docx-editor-core/prosemirror/conversion';
import { fromProseDoc } from '@xcrong/docx-editor-core/prosemirror/conversion/fromProseDoc';
import { singletonManager } from '@xcrong/docx-editor-core/prosemirror/schema';
import { DocumentAgent } from '@xcrong/docx-editor-core/agent';
import type { Comment } from '@xcrong/docx-editor-core/types/content';
import {
  createSuggestionModePlugin,
  setSuggestionMode,
} from '@xcrong/docx-editor-core/prosemirror/plugins';
import {
  measureBlocksWithFloats,
  measureParagraph,
} from '@xcrong/docx-editor-core/layout-bridge/measuring';
import type {
  FloatingImageZone,
  FloatPageGeometry,
} from '@xcrong/docx-editor-core/layout-bridge/measuring';
import { measureTableBlock, resolveHeaderFooter } from '@xcrong/docx-editor-core/layout-bridge';
import { useVisualLineNavigation } from './useVisualLineNavigation';
import { computeCommentAnchorPositions } from '@xcrong/docx-editor-core/layout-bridge/anchorPositions';
import { calibrateAnchorsToContainer } from './sidebarAnchorCalibration';
import {
  applyScrollRestore,
  createRafFrameScheduler,
  DocxEditorEngine,
} from '@xcrong/docx-editor-core/editor';
import type { EngineHost } from '@xcrong/docx-editor-core/editor';
import type { CommandMap } from '@xcrong/docx-editor-core/prosemirror/extensions/types';
import {
  DEFAULT_TEXTBOX_MARGINS,
  DEFAULT_TEXTBOX_WIDTH,
  assertExhaustiveFlowBlock,
} from '@xcrong/docx-editor-core/layout-engine';
import type {
  FlowBlock,
  Layout,
  Measure,
  ParagraphBlock,
  TableBlock,
  ImageBlock,
  TextBoxBlock,
} from '@xcrong/docx-editor-core/layout-engine/types';
import { enclosingSdtGroupIds, applySdtFocus } from '@xcrong/docx-editor-core/layout-painter';
import { suggestingCommandFactories } from './suggestingCommands';
import { notifyRenderedDomContextReady } from './renderedDomContextReady';
import { createRenderedDomContext } from '@xcrong/docx-editor-core/plugin-api/RenderedDomContext';
import type { RenderedDomContext } from '@xcrong/docx-editor-core/plugin-api';
import type { Document, HeaderFooter } from '@xcrong/docx-editor-core/types/document';
import type { LayoutSelectionGate } from '@xcrong/docx-editor-core/prosemirror';

// ProseMirror CSS — must be imported for the hidden editor to work
import 'prosemirror-view/style/prosemirror.css';
import '@xcrong/docx-editor-core/prosemirror/editor.css';
// Adapter-level editor styles (cursor, selection, comment highlights,
// table cell layout, page chrome, hover states). Mirror of React's
// packages/react/src/styles/editor.css minus the @tailwind utilities
// directive. See the file's top banner.
import '../styles/editor.css';

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_PAGE_GAP = 24;

// ============================================================================
// HELPERS
// ============================================================================

// `resolveHeaderFooter` lives in `@xcrong/docx-editor-core/layout-bridge`
// so React and Vue agree on HF lookup; `resolveLayoutGeometry` (used by the
// engine) agrees on twips→px math.

/**
 * Block measurement for the Vue harness. Two-pass HF measurement is still
 * React-only; footnotes are supported via the two-pass layout in
 * `runLayoutPipeline`. Floating-zone orchestration is shared with React
 * via `measureBlocksWithFloats` in core so anchored images, floating
 * textboxes, and floating tables wrap text consistently across adapters.
 *
 * `measureTableBlock` lives in `@xcrong/docx-editor-core/layout-bridge`
 * so React and Vue stay in lockstep on table-cell measurement.
 */
function measureBlock(
  block: FlowBlock,
  contentWidth: number,
  floatingZones?: FloatingImageZone[],
  cumulativeY?: number
): Measure {
  switch (block.kind) {
    case 'paragraph':
      return measureParagraph(block as ParagraphBlock, contentWidth, {
        floatingZones,
        paragraphYOffset: cumulativeY ?? 0,
      });

    case 'table':
      return measureTableBlock(block as TableBlock, contentWidth, measureBlock);

    case 'image': {
      const ib = block as ImageBlock;
      return { kind: 'image', width: ib.width ?? 100, height: ib.height ?? 100 };
    }

    case 'textBox': {
      const tb = block as TextBoxBlock;
      const margins = tb.margins ?? DEFAULT_TEXTBOX_MARGINS;
      const innerWidth = (tb.width ?? DEFAULT_TEXTBOX_WIDTH) - margins.left - margins.right;
      const innerMeasures = tb.content.map((p) => measureParagraph(p, innerWidth));
      const contentHeight = innerMeasures.reduce((sum, m) => sum + m.totalHeight, 0);
      const totalHeight = tb.height ?? contentHeight + margins.top + margins.bottom;
      return {
        kind: 'textBox' as const,
        width: tb.width ?? DEFAULT_TEXTBOX_WIDTH,
        height: totalHeight,
        innerMeasures,
      };
    }

    case 'pageBreak':
      return { kind: 'pageBreak' };

    case 'columnBreak':
      return { kind: 'columnBreak' };

    case 'sectionBreak':
      return { kind: 'sectionBreak' };

    default:
      // Exhaustiveness guard — see FlowBlock in core/layout-engine/types.ts.
      assertExhaustiveFlowBlock(block, 'vue useDocxEditor measureBlock');
  }
}

function measureBlocks(
  blocks: FlowBlock[],
  contentWidth: number | number[],
  pageGeometry?: FloatPageGeometry
): Measure[] {
  return measureBlocksWithFloats(blocks, contentWidth, measureBlock, pageGeometry);
}

// ============================================================================
// COMPOSABLE
// ============================================================================

export interface UseDocxEditorOptions {
  /** Container element for the hidden ProseMirror editor */
  hiddenContainer: Ref<HTMLElement | null>;
  /** Container element for the visible pages */
  pagesContainer: Ref<HTMLElement | null>;
  /** Whether the editor is read-only */
  readOnly?: MaybeRef<boolean>;
  /** Page gap in pixels */
  pageGap?: number;
  /** Current zoom getter (sidebar anchor calibration needs it) */
  getZoom?: () => number;
  /** Callback on document change */
  onChange?: (doc: Document) => void;
  /** Callback on error */
  onError?: (error: Error) => void;
  /** Callback on selection change */
  onSelectionUpdate?: () => void;
  /**
   * Getter for the host's `onRenderedDomContextReady` callback. Read at paint
   * time so a swapped callback is honored without re-creating the composable,
   * and so no context is built while nobody is listening (React guards its
   * `onPainted` hook the same way).
   */
  getOnRenderedDomContextReady?: () => ((context: RenderedDomContext) => void) | undefined;
  /** External ProseMirror plugins supplied by the host app. */
  externalPlugins?: Plugin[];
  /** Coordinates layout updates with visible selection/decoration overlays. */
  syncCoordinator?: LayoutSelectionGate;
  /**
   * Editor mode. When set to `'suggesting'`, the composable toggles the
   * mounted suggestion-mode plugin's active state so typed text becomes
   * tracked changes. Reactive — flip at runtime to switch modes.
   * Mirrors React's `editingMode` prop wiring.
   */
  editorMode?: MaybeRef<'editing' | 'suggesting' | 'viewing'>;
  /** Author name attached to tracked changes minted in suggesting mode. */
  author?: MaybeRef<string>;
}

export interface UseDocxEditorReturn {
  /** ProseMirror editor view (hidden). */
  editorView: ShallowRef<EditorView | null>;
  /** Latest editor state. Updated on each transaction. */
  editorState: ShallowRef<EditorState | null>;
  /** True once the editor view has mounted and a document is loaded. */
  isReady: Ref<boolean>;
  /** Last parse error message, or null if the most recent load succeeded. */
  parseError: Ref<string | null>;
  /**
   * True once a document has been loaded (and until teardown). The gate for
   * the empty/placeholder state — mirrors React's `!history.state` check.
   */
  hasDocument: Ref<boolean>;
  /** True while a document-buffer load is in flight. */
  isLoading: Ref<boolean>;
  /**
   * Fonts the loaded document references that the browser can render (embedded
   * faces + system-resolved), for the picker's "Document fonts" group.
   */
  documentFonts: Ref<FontOption[]>;
  /** Computed page layout. */
  layout: ShallowRef<Layout | null>;
  /**
   * Engine-computed sidebar anchors in pages-container coords. Primary
   * source for UnifiedSidebar; DOM queries only fill missing keys.
   */
  engineAnchorPositions: ShallowRef<Map<string, number>>;
  /** Load a DOCX from a binary buffer. */
  loadBuffer: (buffer: ArrayBuffer | Uint8Array | Blob | File) => Promise<void>;
  /** Load a parsed `Document` directly. */
  loadDocument: (doc: Document) => void;
  /** Serialize the current document to a DOCX blob. */
  save: () => Promise<Blob | null>;
  /** Focus the hidden ProseMirror view. */
  focus: () => void;
  /** Destroy the editor view and clean up listeners. */
  destroy: () => void;
  /** Snapshot the current document model. */
  getDocument: () => Document | null;
  /** Access the extension command map for invoking marks/nodes/features. */
  getCommands: () => CommandMap;
  /** Force a re-layout without a doc change (e.g. after page-setup changes). */
  reLayout: () => void;
  /**
   * Look up the persistent hidden HF EditorView for a HeaderFooter
   * instance. The inline overlay and the click router use this to
   * dispatch selection / focus on the same EditorView the painter reads.
   * Returns null if the document is unloaded or no PM is mounted for
   * the HF's `rId` (cold boot, or just-removed slot).
   */
  getHfPmView: (
    hf: import('@xcrong/docx-editor-core/types/document').HeaderFooter
  ) => EditorView | null;
  /** Get all active header/footer EditorViews mapped by rId. */
  getHfPmViews: () => Map<string, EditorView>;
  /**
   * Re-mount / tear down HF EditorViews to match the current document's
   * `package.headers/footers`. Call this after the inline overlay saves
   * back into `Document.package.headers` (the swap produces new HeaderFooter
   * objects; new EditorViews need to point at the new objects).
   */
  syncHfPMs: () => void;
  /**
   * Subscribe to every HF transaction. `cb(rId, view)` fires after the
   * EditorView's state has been updated. Used by the painted-HF caret
   * overlay and HF UI chrome (toolbar selection sync).
   */
  setHfTransactionListener: (
    cb: ((rId: string, view: EditorView, docChanged: boolean) => void) | null
  ) => void;
  /** Publish a fresh Document object (used by HF materialisation). */
  setDocument: (doc: Document) => void;
  /**
   * Provide the adapter-owned comment list for `save()`. Falls back to
   * the document model when unset.
   */
  setSaveCommentsProvider: (provider: (() => Comment[]) | null) => void;
  /**
   * Provide the adapter-owned resolved-comment id set for highlight
   * rendering. Falls back to undefined (all highlights shown) when unset.
   * Mirrors React's resolvedCommentIds pipeline input.
   */
  setResolvedCommentIdsProvider: (provider: (() => Set<number>) | null) => void;
}
export function useDocxEditor(options: UseDocxEditorOptions): UseDocxEditorReturn {
  const {
    hiddenContainer,
    pagesContainer,
    readOnly = false,
    pageGap = DEFAULT_PAGE_GAP,
    getZoom,
    onChange,
    onError,
    onSelectionUpdate,
    getOnRenderedDomContextReady,
    externalPlugins = [],
    syncCoordinator,
    editorMode,
    author,
  } = options;

  // State
  const document = shallowRef<Document | null>(null);
  const editorView = shallowRef<EditorView | null>(null);
  const editorState = shallowRef<EditorState | null>(null);
  const isReady = ref(false);
  const parseError = ref<string | null>(null);
  const hasDocument = computed(() => document.value !== null);
  // Counter, not a boolean: a superseded load settling must not clear the
  // loading flag while the newer one is still parsing.
  const pendingLoads = ref(0);
  const isLoading = computed(() => pendingLoads.value > 0);
  /**
   * Fonts the loaded document references that the browser can render (embedded
   * faces + system-resolved), for the picker's "Document fonts" group. Mirrors
   * React's `documentFonts` state.
   */
  const documentFonts = ref<FontOption[]>([]);
  /**
   * Latest layout result. Exposed so consumers (PageIndicator, scroll-to-page)
   * can read page count + per-page geometry without re-running the engine.
   * Mirrors React's pagedEditorRef.current.getLayout().
   */
  const layout = shallowRef<Layout | null>(null);
  /**
   * Engine-computed sidebar anchors in pages-container coords (same space
   * as UnifiedSidebar's DOM-derived positions). Primary source; the DOM
   * query in UnifiedSidebar only fills keys missing here (e.g. HF scopes
   * living in a different PM document). Empty until first layout.
   */
  const engineAnchorPositions = shallowRef<Map<string, number>>(new Map());

  // Use the singleton extension manager — same schema used by toProseDoc/commands
  const mgr = singletonManager;

  // ========================================================================
  // Layout pipeline
  // ========================================================================

  // Section split the engine derives geometry from: the body pages use the
  // FIRST section's properties, the trailing section uses
  // `finalSectionProperties`. Mirrors React's PagedEditor split so
  // multi-section docs paginate the lead pages with the correct margins.
  function currentSectionProperties() {
    const body = document.value?.package?.document;
    const initialSp = body?.sections?.[0]?.properties ?? body?.finalSectionProperties ?? null;
    const finalSp = body?.finalSectionProperties ?? initialSp;
    return { initialSp, finalSp };
  }
  // rAF frame source for the engine's coalescer (step 2).
  const frameScheduler = createRafFrameScheduler();

  // Adapter-owned comment list provider (set by DocxEditor.vue from its
  // `comments` ref). Falls back to the document model's comments.
  let saveCommentsProvider: (() => Comment[]) | null = null;
  // Adapter-owned resolved-comment id set for highlight rendering (set by
  // DocxEditor.vue from its `resolvedCommentIds` computed). Falls back to
  // undefined (all highlights shown) when unset.
  let resolvedCommentIdsProvider: (() => Set<number>) | null = null;

  // Visual-line ArrowUp/Down (sticky X + painted-line auto-scroll) for the
  // body PM view. Same core algorithm React wraps in its
  // `useVisualLineNavigation` hook; without this the body view falls back
  // to PM's document-offset stepping, which skips/sticks on wrapped lines
  // and never scrolls the painted line into view (T30).
  const visualLineNav = useVisualLineNavigation(pagesContainer);

  const engineHost: EngineHost = {
    getDocument: () => document.value,
    getStyles: () => document.value?.package?.styles ?? null,
    getTheme: () => document.value?.package?.theme ?? null,
    getSectionProperties: () => currentSectionProperties().initialSp,
    getFinalSectionProperties: () => currentSectionProperties().finalSp,
    getHeaderFooter: () => {
      const { initialSp } = currentSectionProperties();
      const { header, footer, firstHeader, firstFooter } = resolveHeaderFooter(
        document.value,
        initialSp
      );
      return { header, footer, firstHeader, firstFooter };
    },
    getPageGap: () => pageGap,
    getResolvedCommentIds: () => resolvedCommentIdsProvider?.() ?? undefined,
    getHfPmDoc: (hf) => getHfPmView(hf)?.state.doc ?? null,
    measureBlocks,
    getSyncCoordinator: () => syncCoordinator,
    getPagesContainer: () => pagesContainer.value,
    // The Vue pages container scrolls itself (overflowY is set to auto on
    // every paint), so it is its own scroll parent.
    getScrollContainer: () => pagesContainer.value,
    onLayout: (newLayout) => {
      layout.value = newLayout;
    },
    // Sidebar anchors from PM+layout (no DOM dependency, so virtualized
    // pages still anchor). Runs post-paint, so a painted page exists for
    // screen-space calibration. DOM queries in UnifiedSidebar only fill
    // keys missing here (HF scopes in another PM document).
    computeAnchorPositions: (newLayout, newBlocks, newMeasures) => {
      const raw = computeCommentAnchorPositions(
        editorView.value,
        newLayout,
        newBlocks,
        newMeasures,
        0
      );
      return calibrateAnchorsToContainer(pagesContainer, newLayout, raw, getZoom?.() ?? 1);
    },
    onAnchorPositions: (positions) => {
      engineAnchorPositions.value = positions;
    },
    onPaintContainer: () => {
      const container = pagesContainer.value;
      if (!container) return;
      // renderPages sets display:flex on the container — fix scrolling
      container.style.overflowY = 'auto';
      container.style.minHeight = '0';
      // Prevent page elements from stretching to fill the flex container
      for (const child of Array.from(container.children)) {
        (child as HTMLElement).style.flexShrink = '0';
      }
    },
    // Vue applies scroll-restore synchronously post-paint (no post-commit
    // effect like React's useLayoutEffect) and the engine drops its copy.
    onScrollRestore: (pending) => {
      const container = pagesContainer.value;
      if (!container) return false;
      applyScrollRestore(pending, container, container);
      return true;
    },
    // Mirrors React's `onPainted` hook in
    // `react/components/DocxEditor/hooks/useLayoutPipeline.ts`: the engine calls
    // this right after `renderPages`, so the painted pages the context measures
    // already exist.
    onPainted: () => {
      notifyRenderedDomContextReady(
        getOnRenderedDomContextReady?.(),
        pagesContainer.value,
        getZoom?.() ?? 1,
        createRenderedDomContext
      );
    },
    onError: (error) => {
      console.error('[useDocxEditor] Layout pipeline error:', error);
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
    // Transaction loop (step 3): the engine sequences, schedules, and
    // renders; these hooks keep Vue-owned writeback + chrome in place.
    onDocumentChanged: (newState) => {
      // Snapshot marks at cursor for reactive toolbar state. Re-layout on
      // doc changes — coalesced so a burst of keystrokes lays out once per
      // frame (the selection overlay waits via `syncCoordinator`).
      try {
        if (document.value) {
          const updatedDoc = fromProseDoc(newState.doc, document.value);
          document.value = updatedDoc;
          agentRef.current = DocumentAgent.fromDocument(updatedDoc);
          onChange?.(updatedDoc);
        }
      } catch (err) {
        console.error('[useDocxEditor] fromProseDoc error:', err);
      }
    },
    onSelectionTransaction: (newState) => {
      // Selection-only moves don't relayout, so update content-control
      // focus here too; relayouts re-apply it from runLayoutPipeline.
      const pagesEl = pagesContainer.value;
      if (pagesEl) {
        applySdtFocus(
          pagesEl,
          enclosingSdtGroupIds(newState.doc, newState.selection.from, newState.selection.to)
        );
      }
    },
    onSelectionChanged: () => {
      onSelectionUpdate?.();
    },
    getBodyState: () => editorState.value,
    onHfDocumentChanged: (rId, hfState) => {
      // Writeback: sync the HF view's doc back into
      // `Document.package.headers[rId].content` (or `.footers[rId].content`)
      // so `save()` reads the latest HF content.
      const pkg = document.value?.package;
      if (!pkg) return;
      const isHeader = pkg.headers?.has(rId) ?? false;
      const bag = isHeader ? pkg.headers : pkg.footers;
      const hf = bag?.get(rId);
      if (hf) {
        hf.content = proseDocToBlocks(hfState.doc);
        hf.verbatimXml = undefined;
      }
    },
    onHfTransaction: (rId, view, docChanged) => {
      onHfTransactionRef.value?.(rId, view, docChanged);
    },
    scheduleFrame: frameScheduler.scheduleFrame,
    cancelFrame: frameScheduler.cancelFrame,
    // -- view lifecycle (step 4): the engine owns mount/teardown +
    // dispatch routing; this host supplies framework-specific
    // construction (body chrome) and the off-screen HF container.
    mountView: (hostEl, state, dispatch, kind) => {
      if (kind === 'body') {
        return new EditorView(hostEl, {
          state,
          editable: () => !unref(readOnly),
          // Keeps `overflow-anchor` on the PM root across outer-deco sync.
          attributes: { style: 'overflow-anchor: none' },
          // Visual-line ArrowUp/Down before PM's default handling (parity
          // with React's onBodyKeyDown → useVisualLineNavigation).
          handleKeyDown: (view, event) => visualLineNav.handlePMKeyDown(view, event),
          dispatchTransaction(this: EditorView, transaction: Transaction) {
            dispatch(transaction, this);
          },
          // Paginated layer owns scroll; never let PM scroll ancestors.
          handleScrollToSelection: () => true,
          // Prevent focus handling from interfering with visual layer.
          handleDOMEvents: { focus: () => false, blur: () => false },
        });
      }
      return new EditorView(hostEl, {
        state,
        dispatchTransaction(this: EditorView, transaction: Transaction) {
          dispatch(transaction, this);
        },
      });
    },
    destroyView: (view) => {
      view.destroy();
    },
    getHfHostEl: () => ensureHfHost(),
    getBodyExtensionManager: () => mgr,
    getBodyPrefixPlugins: () => [
      createSuggestionModePlugin(unref(editorMode) === 'suggesting', unref(author) ?? 'User'),
      ...externalPlugins,
    ],
    isReadOnly: () => !!unref(readOnly),
    onBodyState: (newState) => {
      editorState.value = newState;
    },
    onBodyViewReady: (view) => {
      // Assign BEFORE the initial layout: engine.run → computeAnchorPositions
      // reads editorView.value, and this hook fires synchronously inside
      // mountBodyView (before createEditorView's post-mount assignment runs).
      // Without this the first layout computes anchors with a null view and
      // engineAnchorPositions stays empty (#109). Mirrors React, where
      // engine.bodyView is already set when onBodyViewReady fires.
      editorView.value = view;
      editorState.value = view.state;
      isReady.value = true;
      // Initial layout + first paint request, mirroring the old
      // createEditorView tail. Runs synchronously inside mountBodyView,
      // the same point the old code laid out (pre-await, post-mount).
      runLayoutPipeline(view.state);
      syncCoordinator?.requestRender();
      // Auto-focus the hidden ProseMirror so the user can start typing
      // immediately, without first clicking into the page. Mirrors React's
      // PagedEditor.handleEditorViewReady. rAF ensures the DOM is painted.
      if (!unref(readOnly)) {
        requestAnimationFrame(() => {
          view.focus();
        });
      }
    },
    getSuggestionState: () => ({
      active: unref(editorMode) === 'suggesting',
      author: unref(author) ?? 'User',
    }),
    getAgent: () => agentRef.current,
    getComments: () =>
      saveCommentsProvider?.() ?? document.value?.package?.document?.comments ?? [],
  };
  const engine = new DocxEditorEngine(engineHost);

  const agentRef: { current: DocumentAgent | null } = { current: null };
  function syncAgent() {
    agentRef.current = document.value ? DocumentAgent.fromDocument(document.value) : null;
  }

  function runLayoutPipeline(state: EditorState) {
    const container = pagesContainer.value;
    if (!container || !document.value) return;
    const computation = engine.run(state);
    if (!computation) return;
    // Keep a content control's boundary visible while the caret is inside it
    // (Word-style focus); re-applied here so it survives every re-paint.
    applySdtFocus(
      container,
      enclosingSdtGroupIds(state.doc, state.selection.from, state.selection.to)
    );
  }

  // Explicit refresh (`reLayout` below: page setup, zoom) stays synchronous —
  // callers read the fresh layout right after, unlike the coalesced
  // transaction path which settles next frame. Step 2 decision.

  // ========================================================================
  // ProseMirror setup
  // ========================================================================

  function createEditorView() {
    const host = hiddenContainer.value;
    if (!host) return;
    // State construction, view construction, and dispatch routing live in
    // the engine (step 4); initial layout + autofocus ride through
    // `onBodyViewReady`, which fires synchronously inside the mount.
    const view = engine.mountBodyView(host, document.value);
    editorView.value = view;
    editorState.value = view.state;

    // Sync the cached host Document with the just-allocated paraIds so
    // getDocument() exposes them before the first edit (#746). The allocation
    // is applied to the state without dispatching (so #738 fires no onChange),
    // which means the normal docChanged → fromProseDoc writeback never ran and
    // the cache stayed at the parsed, id-less doc. Reassigning `document.value`
    // here is silent (onChange only fires from dispatchTransaction) and keeps
    // getDocument() returning the live, mutable cache that page-setup and
    // comment ops rely on.
    if (document.value) {
      try {
        document.value = fromProseDoc(view.state.doc, document.value);
      } catch (err) {
        console.error('[useDocxEditor] paraId cache sync error:', err);
      }
    }
  }

  function destroyEditorView() {
    // Drops the pending coalesced frame too, so a reload (destroy →
    // recreate) can't repaint the old document's state against the new one.
    engine.destroyBodyView();
    editorView.value = null;
    editorState.value = null;
    isReady.value = false;
  }

  // ========================================================================
  // Persistent header/footer PMs (Vue parity for #468 unification, openspec
  // changes/unify-hf-editing). One off-screen EditorView per distinct
  // `rId` in `Document.package.headers ∪ package.footers`. The painter
  // reads from `view.state.doc` via `convertHeaderFooterPmDocToContent`
  // so HF edits live-render in the painter without a second visible PM.
  // ========================================================================

  /** Off-screen host that owns all HF EditorView DOM. */
  const hfHostRef: { current: HTMLDivElement | null } = { current: null };

  function ensureHfHost(): HTMLDivElement {
    if (hfHostRef.current && hfHostRef.current.isConnected) return hfHostRef.current;
    const host = window.document.createElement('div');
    host.dataset.hfHost = 'true';
    host.style.cssText =
      'position: fixed; left: -9999px; top: 0; opacity: 0; z-index: -1; pointer-events: none;';
    window.document.body.appendChild(host);
    hfHostRef.current = host;
    return host;
  }

  /**
   * Resolve a HeaderFooter instance to its `rId` by walking
   * `Document.package.headers/footers`. Identity match — both maps share
   * a single HeaderFooter object per `rId` across sections that reference
   * it (the spec-faithful sharing-by-reference pattern). Returns null
   * when the doc is unloaded or the HF isn't currently in the package
   * (e.g. just removed).
   */
  function findHfRid(hf: HeaderFooter): string | null {
    const pkg = document.value?.package;
    if (!pkg) return null;
    if (pkg.headers) {
      for (const [rId, value] of pkg.headers) if (value === hf) return rId;
    }
    if (pkg.footers) {
      for (const [rId, value] of pkg.footers) if (value === hf) return rId;
    }
    return null;
  }

  /**
   * Public lookup used by the inline overlay + click router. Returns the
   * persistent EditorView for the HF instance, or null when no PM is yet
   * mounted (cold boot, or the HF was just materialised at runtime).
   */
  function getHfPmView(hf: HeaderFooter): EditorView | null {
    const rId = findHfRid(hf);
    if (!rId) return null;
    return engine.getHfView(rId);
  }

  /**
   * Mount missing HF EditorViews and tear down stale ones to match the
   * current `Document.package.headers/footers`. Construction + dispatch
   * live in the engine (step 4); the trigger stays adapter-side. Called
   * on every document load + after the inline overlay's save
   * (`package.headers` swap).
   */
  function syncHfPMs() {
    engine.syncHfViews(document.value);
  }

  function destroyHfPMs() {
    engine.destroyHfViews();
    if (hfHostRef.current) {
      hfHostRef.current.remove();
      hfHostRef.current = null;
    }
  }

  // Sync editorMode/author to the mounted suggestion-mode plugin.
  // Mirrors React's DocxEditor.tsx useEffect that calls setSuggestionMode
  // whenever editingMode or author changes. Without this watch, the Vue
  // `mode="suggesting"` prop would not actually activate the plugin —
  // typed text would land as plain edits.
  watch(
    [() => unref(editorMode), () => unref(author), editorView],
    ([mode, who, view]) => {
      const active = mode === 'suggesting';
      if (view) {
        setSuggestionMode(active, view.state, view.dispatch, who);
      }
      for (const hfView of engine.getHfViews().values()) {
        setSuggestionMode(active, hfView.state, hfView.dispatch, who);
      }
    },
    { immediate: true }
  );

  // Listener slot — DocxEditor.vue subscribes here to update caret + UI
  // chrome on every HF transaction. Held in a ref so swapping it doesn't
  // require resetting the `dispatchTransaction` closure on each EditorView.
  const onHfTransactionRef: {
    value: ((rId: string, view: EditorView, docChanged: boolean) => void) | null;
  } = {
    value: null,
  };
  function setHfTransactionListener(
    cb: ((rId: string, view: EditorView, docChanged: boolean) => void) | null
  ) {
    onHfTransactionRef.value = cb;
  }

  // ========================================================================
  // Document loading
  // ========================================================================

  async function loadBuffer(buffer: ArrayBuffer | Uint8Array | Blob | File) {
    parseError.value = null;
    isReady.value = false;
    pendingLoads.value++;

    try {
      const doc = await engine.load(buffer);
      if (!doc) return; // stale: a newer load started while parsing
      document.value = doc;
      updateDocumentFonts(doc);

      // Recreate PM view with new document
      destroyEditorView();
      destroyHfPMs();
      createEditorView();
      syncHfPMs();
      syncAgent();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      parseError.value = error.message;
      onError?.(error);
    } finally {
      pendingLoads.value--;
    }
  }

  function loadDocument(doc: Document) {
    parseError.value = null;
    document.value = doc;
    updateDocumentFonts(doc);
    destroyEditorView();
    destroyHfPMs();
    createEditorView();
    syncHfPMs();
    syncAgent();
  }

  // Surface the document's own renderable fonts (embedded faces loaded by
  // parseDocx; system fonts probed) in the picker. Mirrors React's loader.
  function updateDocumentFonts(doc: Document) {
    documentFonts.value = getRenderableDocumentFonts(doc, {
      embeddedFamilies: getEmbeddedFontFamilies(doc.package?.fontTable),
    });
  }

  // ========================================================================
  // Public API
  // ========================================================================

  async function save(): Promise<Blob | null> {
    const buffer = await engine.save({ selective: true });
    if (!buffer) return null;
    return new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }

  function focus() {
    editorView.value?.focus();
  }

  function destroy() {
    destroyEditorView(); // cancels the layout scheduler
    destroyHfPMs();
    engine.cancelLoads();
    resetDocumentFonts();
    agentRef.current = null;
    document.value = null;
  }

  function getDocument(): Document | null {
    return document.value;
  }

  // ========================================================================
  // Lifecycle
  // ========================================================================

  onBeforeUnmount(() => {
    destroy();
  });

  function getCommands(): CommandMap {
    // Overlay the suggesting-tracked `commands/*` wrappers (issue #127)
    // over the manager's bare commands so name-based callers (Toolbar,
    // TableToolbar, menus, context menus) mint revisions in suggesting
    // mode — the same wrappers React calls directly. Closed-mode
    // behavior is unchanged: the wrappers run the bare command untouched.
    return { ...mgr.getCommands(), ...suggestingCommandFactories };
  }

  return {
    // State
    editorView,
    editorState,
    isReady,
    parseError,
    hasDocument,
    isLoading,
    documentFonts,
    layout,
    engineAnchorPositions,

    // Actions
    loadBuffer,
    loadDocument,
    save,
    focus,
    destroy,
    getDocument,
    getCommands,
    /** Force a re-layout without a doc change (e.g. after page-setup changes). */
    reLayout() {
      if (editorView.value) runLayoutPipeline(editorView.value.state);
    },

    // HF unification surface — phase 6 of openspec/changes/unify-hf-editing.
    getHfPmView,
    getHfPmViews(): Map<string, EditorView> {
      return engine.getHfViews();
    },
    syncHfPMs,
    setHfTransactionListener,
    /**
     * Publish a fresh Document object — used by HF materialisation in
     * usePagesPointer to push a new doc identity that watchers can observe.
     */
    setDocument(doc: Document) {
      document.value = doc;
    },
    /**
     * Provide the adapter-owned comment list for `save()` (the SFC's
     * `comments` ref). Falls back to the document model when unset.
     */
    setSaveCommentsProvider(provider: (() => Comment[]) | null) {
      saveCommentsProvider = provider;
    },
    /**
     * Provide the adapter-owned resolved-comment id set for highlight
     * rendering (the SFC's `resolvedCommentIds` computed).
     */
    setResolvedCommentIdsProvider(provider: (() => Set<number>) | null) {
      resolvedCommentIdsProvider = provider;
    },
  };
}
