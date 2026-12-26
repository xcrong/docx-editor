/**
 * Public type surface for `<DocxEditor>`.
 *
 * Mirrors the React adapter's `DocxEditorProps` / `DocxEditorRef` / `EditorMode`
 * exports — the names match deliberately so shared docs only differ by package
 * name. `DocxEditorRef` borrows its base shape from
 * `EditorRefLike` (Decision 10) so React + Vue cannot drift on the agent SDK
 * surface they share.
 */

import type { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Document, Theme } from '@xcrong/docx-editor-core/types/document';
import type { Comment } from '@xcrong/docx-editor-core/types/content';
import type { SelectionState } from '@xcrong/docx-editor-core/prosemirror';
import type { DocxInput } from '@xcrong/docx-editor-core/utils';
import type { PrintOptions } from '@xcrong/docx-editor-core';
import type { ScrollToParaIdOptions } from '@xcrong/docx-editor-core/utils';
import type { FontOption } from '@xcrong/docx-editor-core/utils/fontOptions';
import type { FontDefinition } from '@xcrong/docx-editor-core/utils';
import type { StyleValue, VNodeChild } from 'vue';
import type { EditorRefLike } from '@xcrong/docx-editor-agents/bridge';
import type { PMContentControl } from '@xcrong/docx-editor-core/prosemirror';
import type { RenderedDomContext } from '@xcrong/docx-editor-core/plugin-api';
import type { ContentControlFilter, ContentControlValue } from '@xcrong/docx-editor-core/agent';
import type { Translations } from '@xcrong/docx-editor-i18n';
import type { VueSidebarItem } from '../../plugin-api/types';

export type EditorMode = 'editing' | 'suggesting' | 'viewing';

/**
 * Public props for the Vue editor component.
 */
export interface DocxEditorProps {
  /** Document data — ArrayBuffer, Uint8Array, Blob, or File. */
  documentBuffer?: DocxInput | null;
  /** Pre-parsed document model, alternative to documentBuffer. */
  document?: Document | null;
  /** Whether to show the main formatting toolbar. */
  showToolbar?: boolean;
  /**
   * Whether to show `File > Open` and enable Cmd/Ctrl+O (default: true).
   * Set false when you provide your own open action elsewhere.
   */
  showFileOpen?: boolean;
  /** Whether to show the Help menu in the menu bar (default: true). */
  showHelpMenu?: boolean;
  /** Whether to show the title/menu bar. Vue-only chrome toggle. */
  showMenuBar?: boolean;
  /** Whether to show page rulers. */
  showRuler?: boolean;
  /** Unit for ruler display (default: 'inch') */
  rulerUnit?: 'inch' | 'cm';
  /**
   * Whether to show page margin guides/boundaries (default: false).
   * Declared for surface parity with React — neither adapter renders margin
   * guides yet, so this is currently a no-op.
   */
  showMarginGuides?: boolean;
  /**
   * Color for margin guides (default: '#c0c0c0').
   * Declared for surface parity with React — neither adapter renders margin
   * guides yet, so this is currently a no-op.
   */
  marginGuideColor?: string;
  /** Document name shown in the title bar. */
  documentName?: string;
  /** Whether the editor is read-only. */
  readOnly?: boolean;
  /** Author name used for comments and tracked changes created in the UI. Defaults to `'User'`. */
  author?: string;
  /** Editor mode: direct editing, suggesting, or viewing. */
  mode?: EditorMode;
  /** Callback when the editing mode changes. */
  onModeChange?: (mode: EditorMode) => void;
  /** Controlled comments-sidebar visibility; source of truth when set. Pair with `onCommentsSidebarOpenChange`; omit for the default self-managed behavior. */
  commentsSidebarOpen?: boolean;
  /** Fires with the next open state whenever the editor wants to show or hide the comments sidebar. Fires in both controlled and uncontrolled modes. */
  onCommentsSidebarOpenChange?: (open: boolean) => void;
  /** Translation overrides merged with English fallback. */
  i18n?: Translations;
  /** Theme override used for toolbar color palettes when the document has no theme. */
  theme?: Theme | null;
  /** Color theme mode for UI styling. `'system'` follows the OS preference. */
  colorMode?: 'light' | 'dark' | 'system';
  /** External ProseMirror plugins supplied by the host app. */
  externalPlugins?: Plugin[];
  /** Rendered DOM context from PluginHost (for sidebar position resolution). */
  pluginRenderedDomContext?: RenderedDomContext | null;
  /**
   * Absolutely-positioned overlay slot for plugin UI (highlights, annotations).
   * Rendered over the pages in the same place React's `pluginOverlays` lands:
   * inset 0, `pointer-events: none`, `z-index: 8`, after the image selection
   * overlay and before the decoration layer so plugin marks stay passive.
   * Accepts a ready VNode or a thunk returning one (re-evaluated on render).
   */
  pluginOverlays?: VNodeChild | (() => VNodeChild);
  /**
   * Sidebar items contributed by plugins, rendered alongside the comment and
   * tracked-change cards through the same collision pass. Mirrors React's
   * `pluginSidebarItems`.
   */
  pluginSidebarItems?: VueSidebarItem[];
  /**
   * When true, the editor treats the `document` prop as a schema seed only and
   * does not load it into ProseMirror on mount. Content is expected to come from
   * external sources — typically `externalPlugins` such as `ySyncPlugin` from
   * `y-prosemirror`, but also any code that dispatches transactions directly.
   *
   * You must still pass a `document` prop (e.g., `createEmptyDocument()`) so the
   * editor can build its schema and render the shell.
   */
  externalContent?: boolean;
  /** Whether to show the zoom controls in the toolbar. */
  showZoomControl?: boolean;
  /** Initial zoom level. */
  initialZoom?: number;
  /** Custom toolbar content appended after the built-in controls. */
  toolbarExtra?: () => VNodeChild;
  /**
   * Custom content rendered while the document buffer is being parsed. Takes a
   * render function (like `renderLogo` / `toolbarExtra`) or a plain
   * `VNodeChild`. Omit to keep the default `Loading...` text.
   */
  loadingIndicator?: VNodeChild | (() => VNodeChild);
  /**
   * Empty state rendered while no document is loaded (no `document` /
   * `documentBuffer` supplied, or a load produced no document). Takes a render
   * function (like `renderLogo` / `toolbarExtra`) or a plain `VNodeChild`.
   * Omit to render the default "No document loaded" empty state.
   */
  placeholder?: VNodeChild | (() => VNodeChild);
  /** Additional CSS class name on the editor root. */
  className?: string;
  /** Additional inline styles on the editor root. */
  style?: StyleValue;
  /** Whether to show the document outline panel initially. */
  showOutline?: boolean;
  /** Whether to show the floating outline toggle button. */
  showOutlineButton?: boolean;
  /** Custom list of fonts shown in the font-family dropdown. */
  fontFamilies?: ReadonlyArray<string | FontOption>;
  /**
   * Custom font faces to register before the editor measures text. Each entry
   * injects an `@font-face` rule. Pass a URL (woff2/woff/ttf/otf), an
   * ArrayBuffer, or omit `src` to load by name from Google Fonts (requires
   * `setGoogleFontsEnabled(true)` opt-in; disabled by default). Multiple
   * entries can share `family` to register different weights/styles.
   */
  fonts?: ReadonlyArray<FontDefinition>;
  /**
   * Text-watermark presets shown in the watermark dialog's preset dropdown.
   * Omit to use the built-in MS Word phrases (`DEFAULT_WATERMARK_PRESETS`).
   * Pass an empty array to hide the preset dropdown.
   */
  watermarkPresets?: readonly string[];
  /** Print options for print preview */
  printOptions?: PrintOptions;
  /**
   * Callback fired when the print action is triggered. Pass it to enable the
   * `File > Print` menu entry; omit to hide. The `editor.print()` ref method
   * also invokes this callback.
   */
  onPrint?: () => void;
  /** Callback when content is copied */
  onCopy?: () => void;
  /** Callback when content is cut */
  onCut?: () => void;
  /** Callback when content is pasted */
  onPaste?: () => void;
  /**
   * Callback fired once the editor serializes the document on save/download,
   * with the .docx bytes. The `save()` ref method fires it too.
   */
  onSave?: (buffer: ArrayBuffer) => void;
  /**
   * Callback when a DOCX file is selected through `File > Open` or Cmd/Ctrl+O.
   * Pass it to route the picked file through your own import pipeline. Omit it
   * to keep the built-in local document load behavior.
   */
  onOpen?: (file: File) => void | Promise<void>;
  /** Disable Cmd/Ctrl+F and Cmd/Ctrl+H interception. */
  disableFindReplaceShortcuts?: boolean;
  /** Custom logo/icon renderer for the title bar. Slots remain preferred in templates. */
  renderLogo?: () => VNodeChild;
  /** Callback when the document name changes. */
  onDocumentNameChange?: (name: string) => void;
  /** Whether the document name is editable. */
  documentNameEditable?: boolean;
  /** Custom right-side actions renderer for the title bar. Slots remain preferred in templates. */
  renderTitleBarRight?: () => VNodeChild;
  /** Callback fired whenever the document changes. Mirrors the `@change` event. */
  onChange?: (document: Document) => void;
  /** Callback fired when the editor errors (parse/layout/font). Mirrors the `@error` event. */
  onError?: (error: Error) => void;
  /** Callback fired once the editor's fonts have loaded. Mirrors React's `onFontsLoaded`. */
  onFontsLoaded?: () => void;
  /** Callback fired when the selection changes, with the current selection state (or null). */
  onSelectionChange?: (state: SelectionState | null) => void;
  /** Callback fired once the underlying ProseMirror EditorView is ready. */
  onEditorViewReady?: (view: EditorView) => void;
  /**
   * Callback when rendered DOM context is ready (for plugin overlays and
   * position mapping). Fires after each paint pass with a context over the
   * painted pages container, once the pages DOM exists. Mirrors React's prop
   * of the same name.
   */
  onRenderedDomContextReady?: (context: RenderedDomContext) => void;
  /** Callback fired when a top-level comment is added via the UI. */
  onCommentAdd?: (comment: Comment) => void;
  /** Callback fired when a comment is resolved via the UI. Receives the comment with `done: true`. */
  onCommentResolve?: (comment: Comment) => void;
  /** Callback fired when a comment (and its replies) is deleted via the UI. */
  onCommentDelete?: (comment: Comment) => void;
  /** Callback fired when a reply is added to a comment via the UI. */
  onCommentReply?: (reply: Comment, parent: Comment) => void;
  /**
   * Controlled comments array. When provided, the editor reads comment thread
   * metadata (text, author, replies, resolved status) from this prop instead
   * of internal state, and emits every change through `onCommentsChange`.
   *
   * Use this with collaboration backends (Yjs, Liveblocks, Automerge, …) so
   * comment threads sync across peers — the PM document only carries the
   * range markers; thread metadata lives outside the doc and needs its own
   * sync channel.
   *
   * If omitted, the editor falls back to internal state (current behavior).
   * The granular `onCommentAdd`/`onCommentResolve`/`onCommentDelete`/
   * `onCommentReply` callbacks fire in both modes.
   */
  comments?: Comment[];
  /** Fires whenever the comments array changes (add/reply/resolve/unresolve/delete). Fires in both controlled and uncontrolled modes. */
  onCommentsChange?: (comments: Comment[]) => void;
  /**
   * Mount a controllable agent panel on the right side of the editor. The
   * panel is the chrome (header, close button, drag-resize); the consumer
   * supplies whatever content goes inside via `render` — typically a chat
   * UI from `@ai-sdk/vue`'s `useChat`, `assistant-ui`, or any other
   * framework. We do not ship message bubbles, a composer, or a chat engine.
   *
   * Three control patterns:
   *  - **Uncontrolled**: `:agent-panel="{ render }"` — toolbar button + panel
   *    close button toggle the panel. Width persists to localStorage.
   *  - **Controlled**: `:agent-panel="{ render, open, onOpenChange }"` — the
   *    consumer owns open state (e.g. tied to a global menu).
   *  - **Headless**: omit `agentPanel`, use the toolkit directly via
   *    `useAgentBridge` — render the panel anywhere you want.
   */
  agentPanel?: AgentPanelOptions;
}

/**
 * Options for the agent panel mount on the right side of the editor.
 *
 * Three control patterns:
 *  - **Uncontrolled**: `agentPanel={{ render }}` — toolbar button + panel
 *    close button toggle the panel. Width persists to localStorage.
 *  - **Controlled**: `agentPanel={{ render, open, onOpenChange }}` — the
 *    consumer owns open state (e.g. tied to a global menu).
 *  - **Headless**: omit `agentPanel`, use the toolkit directly via
 *    `useAgentBridge` — render the panel anywhere you want.
 */
export interface AgentPanelOptions {
  /** Render-prop returning the panel content. Called only when open. */
  render: (ctx: { close: () => void }) => VNodeChild;
  /** Controlled open state. Omit for uncontrolled. */
  open?: boolean;
  /** Fires when toolbar button or panel close button is clicked. */
  onOpenChange?: (open: boolean) => void;
  /** Show the toolbar toggle button. Default: true. */
  showToolbarButton?: boolean;
  /** Optional badge / dot on the toolbar button. */
  toolbarBadge?: VNodeChild;
  /** Optional panel title. Default: t('agentPanel.defaultTitle'). */
  title?: string;
  /** Optional panel header icon. Default: sparkle. */
  icon?: VNodeChild;
  /** Initial panel width in px (uncontrolled). Default: 360. */
  defaultWidth?: number;
  /** Min drag width. Default: 280. */
  minWidth?: number;
  /** Max drag width. Default: 600. */
  maxWidth?: number;
}

/**
 * Public ref shape for `<DocxEditor>`. Exposes the full editor-scope
 * `EditorRefLike` contract so the agent bridge can attach to either
 * React or Vue without an adapter shim.
 */
export type DocxEditorRef = EditorRefLike & {
  /** Agent instance access is React-only today; Vue returns null for API parity. */
  getAgent(): null;
  /** Save the document and return DOCX bytes, matching React's component ref. */
  save(): Promise<ArrayBuffer | null>;
  /** Set zoom level (1.0 = 100%). */
  setZoom(zoom: number): void;
  /** Get current zoom level. */
  getZoom(): number;
  /** Focus the editor's hidden ProseMirror view. Vue-only — not in EditorRefLike. */
  focus(): void;
  /** Scroll to a body paragraph by Word `w14:paraId`, optionally flashing it. */
  scrollToParaId(paraId: string, options?: ScrollToParaIdOptions): boolean;
  /** Scroll the visible pages to a 1-indexed page number. */
  scrollToPage(pageNumber: number): void;
  /** Scroll to a raw ProseMirror document position. */
  scrollToPosition(pmPos: number): void;
  /**
   * Scroll the comment with the given id into view and select its anchored
   * range so the selection overlay highlights it. False when the id no longer
   * resolves (the comment was deleted or its anchored text removed).
   */
  scrollToCommentId(commentId: number): boolean;
  /**
   * Scroll the tracked change with the given revision id into view and select
   * its range so the selection overlay highlights it. False when the id no
   * longer resolves (the change was accepted/rejected/deleted).
   */
  scrollToChangeId(revisionId: number): boolean;
  /**
   * Select the position range `[from, to]` so the selection overlay highlights
   * it, and scroll its start into view. No-op for a malformed range or a
   * `from` past the document end; `to` is clamped to the document size.
   */
  highlightRange(from: number, to: number): void;
  /** Open print preview / browser print. */
  openPrintPreview(): void;
  /** Print the document. */
  print(): void;
  /** Load a pre-parsed document programmatically. */
  loadDocument(doc: Document): void;
  /** Load a DOCX buffer programmatically. */
  loadDocumentBuffer(buffer: DocxInput): Promise<void>;
  /** Tear down the editor (destroys the PM view + frees listeners). */
  destroy(): void;
  /** List block-level content controls (SDTs), optionally filtered by tag/alias/id/type. */
  getContentControls(filter?: ContentControlFilter): PMContentControl[];
  /** Scroll the first content control matching `filter` into view. False if none. */
  scrollToContentControl(filter: ContentControlFilter): boolean;
  /** Replace a control's content by tag with `text`. False if no match; throws if locked. */
  setContentControlContent(
    filter: ContentControlFilter,
    text: string,
    options?: { force?: boolean }
  ): boolean;
  /** Remove a control by tag (or unwrap with `keepContent`). False if no match; throws if locked. */
  removeContentControl(
    filter: ContentControlFilter,
    options?: { force?: boolean; keepContent?: boolean }
  ): boolean;
  /** Set a typed value (dropdown / checkbox / date) on a control by tag. False if no match. */
  setContentControlValue(
    filter: ContentControlFilter,
    value: ContentControlValue,
    options?: { force?: boolean }
  ): boolean;
};
