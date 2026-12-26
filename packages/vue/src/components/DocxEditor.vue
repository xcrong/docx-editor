<template>
  <div
    :class="[
      'docx-editor-vue ep-root paged-editor',
      isDark ? 'dark' : '',
      className,
      {
        'paged-editor--readonly': readOnly,
        'paged-editor--hf-editing': hfEdit !== null,
        'paged-editor--editing-header': hfEdit?.position === 'header',
        'paged-editor--editing-footer': hfEdit?.position === 'footer',
      },
    ]"
    :style="style"
  >
    <div class="docx-editor-vue__toolbar-shell">
      <DocxEditorMenuBar
        :show-menu-bar="showMenuBar"
        :document-name="documentName"
        :document-name-editable="documentNameEditable"
        :show-file-open="showFileOpen"
        :show-help-menu="showHelpMenu"
        :render-logo="renderLogo"
        :render-title-bar-right="renderTitleBarRight"
        @rename="handleDocumentNameChange"
        @menu-action="handleMenuAction"
        @insert-table="handleMenuTableInsert"
      >
        <template #title-bar-left><slot name="title-bar-left" /></template>
        <template #title-bar-right><slot name="title-bar-right" /></template>
      </DocxEditorMenuBar>

      <!-- Toolbar pill: formatting buttons + editing-mode dropdown. TableToolbar
           renders into the `table-context` slot (inline in the same pill); the
           slot is empty when the cursor isn't in a table. -->

      <Toolbar
        v-if="showToolbar"
        :view="activeFormattingView"
        :get-commands="getCommands"
        :state-tick="stateTick"
        :zoom-percent="zoomPercent"
        :is-min-zoom="isMinZoom"
        :is-max-zoom="isMaxZoom"
        :zoom-presets="ZOOM_PRESETS"
        :show-zoom-control="showZoomControl"
        :editor-mode="editorMode"
        :comments-sidebar-open="showSidebar"
        :agent-panel="agentPanel"
        :agent-panel-open="agentPanelOpen"
        :image-context="imageToolbarContext"
        :theme="documentTheme"
        :font-families="fontFamilies"
        :document-fonts="documentFonts"
        :document-styles="styleDefinitions?.styles"
        :style-definitions="styleDefinitions"
        @insert-link="showHyperlink = true"
        @apply-style="handleApplyStyle"
        @zoom-in="zoomIn"
        @zoom-out="zoomOut"
        @zoom-set="setZoom"
        @toggle-sidebar="handleToggleSidebar"
        @toggle-agent-panel="setAgentPanelOpen(!agentPanelOpen)"
        @mode-change="setEditorMode"
        @review-accept="handleReviewAcceptAtCursor"
        @review-reject="handleReviewRejectAtCursor"
        @review-accept-all="handleReviewAcceptAll"
        @review-reject-all="handleReviewRejectAll"
        @review-prev="handleReviewNavigate('prev')"
        @review-next="handleReviewNavigate('next')"
        @image-wrap-type="handleToolbarImageWrap"
        @image-properties="showImageProperties = true"
        @image-transform="handleImageTransform"
      >
        <template #table-context>
          <TableToolbar
            :view="activeFormattingView"
            :get-commands="getCommands"
            :state-tick="stateTick"
            :theme="documentTheme"
          />
        </template>
        <template v-if="toolbarExtra" #toolbar-extra>
          <component :is="toolbarExtra" />
        </template>
        <template v-else #toolbar-extra>
          <slot name="toolbar-extra" />
        </template>
      </Toolbar>
    </div>

    <DocxEditorDialogs
      v-model:show-find-replace="showFindReplace"
      v-model:show-hyperlink="showHyperlink"
      v-model:show-insert-symbol="showInsertSymbol"
      v-model:show-image-properties="showImageProperties"
      v-model:show-page-setup="showPageSetup"
      v-model:show-watermark="showWatermark"
      v-model:show-keyboard-shortcuts="showKeyboardShortcuts"
      :view="editorView"
      :bookmarks="bookmarkOptions"
      :selected-image-pm-pos="selectedImage?.pmPos ?? null"
      :section-properties="currentSectionProps"
      :current-watermark="currentWatermark"
      :watermark-presets="watermarkPresets"
      :scroll-visible-position-into-view="scrollVisiblePositionIntoView"
      @insert-symbol="handleInsertSymbol"
      @hyperlink-submit="handleHyperlinkSubmit"
      @hyperlink-remove="handleHyperlinkRemove"
      @page-setup-apply="handlePageSetupApply"
      @watermark-apply="handleWatermarkApply"
    />

    <div v-if="parseError" class="docx-editor-vue__error">
      {{ parseError }}
    </div>

    <div v-else-if="showEmptyState" class="docx-editor-vue__empty">
      <PlaceholderSlot v-if="placeholder" :content="placeholder" />
      <DefaultPlaceholder v-else />
    </div>

    <!-- `externalContent` treats `document` as a schema seed only; the host owns
         the content, so there is no parse phase to show a loading indicator for. -->
    <div v-else-if="!isReady && !externalContent" class="docx-editor-vue__loading">
      <LoadingIndicatorSlot v-if="loadingIndicator" :content="loadingIndicator" />
      <template v-else>Loading...</template>
    </div>

    <div ref="hiddenPmRef" class="docx-editor-vue__hidden-pm paged-editor__hidden-pm" />

    <div class="docx-editor-vue__editor-scroll" @mousedown="handleEditorScrollMouseDown">
      <div class="docx-editor-vue__editor-area">
        <div
          ref="pagesViewportRef"
          class="docx-editor-vue__pages-viewport"
          @mousedown="handlePagesMouseDown"
          @mousemove="handlePagesMouseMove"
          @click="handlePagesClick"
          @dblclick="handlePagesDoubleClick"
          @contextmenu.prevent="handleContextMenu"
          @wheel="handleZoomWheel"
        >
          <div
            v-if="showRuler && currentSectionProps"
            class="docx-editor-vue__ruler-row"
            :style="rulerRowStyle"
          >
            <HorizontalRuler
              :section-props="currentSectionProps"
              :zoom="zoom"
              :unit="rulerUnit"
              :editable="!readOnly"
              :indent-left="rulerIndents.indentLeft"
              :indent-right="rulerIndents.indentRight"
              :first-line-indent="rulerIndents.firstLineIndent"
              :hanging-indent="rulerIndents.hangingIndent"
              :tab-stops="rulerIndents.tabStops"
              @left-margin-change="handleLeftMarginChange"
              @right-margin-change="handleRightMarginChange"
              @indent-left-change="handleIndentLeftChange"
              @indent-right-change="handleIndentRightChange"
              @first-line-indent-change="handleFirstLineIndentChange"
              @tab-stop-remove="handleTabStopRemove"
            />
          </div>

          <div
            class="docx-editor-vue__editor-content-wrapper"
            :style="{
              position: 'relative',
              display: 'flex',
              flex: '1 0 auto',
              flexDirection: 'column',
              minHeight: '100%',
              minWidth: minLayoutWidth + 'px',
            }"
          >
            <div v-if="showRuler && currentSectionProps" class="docx-editor-vue__vertical-ruler">
              <VerticalRuler
                :section-props="currentSectionProps"
                :zoom="zoom"
                :unit="rulerUnit"
                :editable="!readOnly"
                @top-margin-change="handleTopMarginChange"
                @bottom-margin-change="handleBottomMarginChange"
              />
            </div>
            <div
              ref="pagesRef"
              class="docx-editor-vue__pages paged-editor__pages"
              :style="pagesContainerStyle"
            />

            <!-- Sidebar rail lives inside the content-width wrapper (NOT the
              viewport) so `left: calc(50% + …)` resolves against the same
              content center the page centers in — mirrors React, where the
              sidebar overlay spans the content-width container. When the
              wrapper overflows the viewport (sidebar open reserves 352px),
              a viewport-anchored 50% drifts left of the page and the rail
              overlaps the document. -->
            <CommentMarginMarkers
              :comments="comments"
              :pages-container="pagesRef"
              :zoom="zoom"
              :page-width-px="pageWidthPx"
              :sidebar-open="sidebarOpen"
              :resolved-comment-ids="resolvedCommentIds"
              :engine-anchor-positions="engineAnchorPositions"
              @marker-click="handleMarkerClick"
            />

            <UnifiedSidebar
              :is-open="sidebarOpen"
              :comments="comments"
              :tracked-changes="trackedChanges"
              :plugin-sidebar-items="pluginSidebarItems"
              :engine-anchor-positions="engineAnchorPositions"
              :rendered-dom-context="props.pluginRenderedDomContext ?? null"
              :add-comment-y-position="addCommentYPosition"
              :show-resolved="true"
              :pages-container="pagesRef"
              :page-width-px="pageWidthPx"
              :zoom="zoom"
              :active-item-id="activeSidebarItem"
              @close="showSidebar = false"
              @add-comment="handleAddComment"
              @cancel-add-comment="handleCancelAddComment"
              @comment-reply="handleCommentReply"
              @comment-resolve="handleCommentResolve"
              @comment-unresolve="handleCommentUnresolve"
              @comment-delete="handleCommentDelete"
              @accept-change="handleAcceptChange"
              @reject-change="handleRejectChange"
              @accept-change-by-id="handleAcceptChangeById"
              @reject-change-by-id="handleRejectChangeById"
              @tracked-change-reply="handleTrackedChangeReply"
              @update:active-item-id="(id: string | null) => (activeSidebarItem = id)"
              @navigate="handleSidebarNavigate"
            />
          </div>

          <ContentControlWidgets v-if="!readOnly" :container="pagesRef" :view="editorView" />

          <InlineHeaderFooterEditor
            :is-open="hfEdit !== null"
            :position="hfEdit?.position ?? 'header'"
            :view="activeHfView"
            :target-rect="hfEdit?.targetRect ?? null"
            @save="handleHfSave"
            @close="hfEdit = null"
            @remove="handleHfRemove"
          />

          <!-- HF selection overlay: blue highlight rects for a drag-selected range
               in the painted header/footer. Coords are viewport-relative (position:
               fixed), recomputed on every HF transaction and on scroll/resize. -->
          <div
            v-for="(rect, i) in hfEdit ? hfSelectionRects : []"
            :key="`hf-sel-${i}-${rect.top}-${rect.left}`"
            class="vue-hf-sel-rect"
            aria-hidden="true"
            :style="{
              position: 'fixed',
              top: `${rect.top}px`,
              left: `${rect.left}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
              background: 'var(--doc-selection)',
              pointerEvents: 'none',
              zIndex: 9998,
            }"
          />

          <div
            v-if="hfEdit && hfCaretRect"
            aria-hidden="true"
            :style="{
              position: 'fixed',
              top: `${hfCaretRect.top}px`,
              left: `${hfCaretRect.left}px`,
              width: '2px',
              height: `${hfCaretRect.height}px`,
              background: '#4285f4',
              pointerEvents: 'none',
              zIndex: 9999,
              animation: 'hf-caret-blink 1.06s steps(1) infinite',
            }"
          />

          <ImageSelectionOverlay
            :image-info="selectedImage"
            :zoom="zoom"
            :view="editorView"
            @open-properties="showImageProperties = true"
            @deselect="selectedImage = null"
            @interact-start="imageInteracting = true"
            @interact-end="imageInteracting = false"
            @context-menu="handleSelectedImageContextMenu"
          />

          <!-- Plugin overlays (highlights, annotations) — same slot React
             renders: absolute inset over the pages, passive (pointer-events:
             none), above the image selection overlay and below the decoration
             layer so plugin marks never steal clicks or cover decorations. -->
          <div
            v-if="pluginOverlays"
            class="paged-editor__plugin-overlays"
            :style="pluginOverlaysStyle"
          >
            <PluginOverlaysSlot :content="pluginOverlays" />
          </div>

          <DecorationLayer
            :get-view="getEditorViewForDecorations"
            :get-pages-container="getPagesContainerForDecorations"
            :zoom="zoom"
            :transaction-version="stateTick"
            :sync-coordinator="syncCoordinator"
          />

          <!-- Floating "Add comment" button — appears at the right edge
             of the page when the user has a non-empty selection. -->
          <button
            v-if="floatingCommentBtn && !isAddingComment && !readOnly"
            type="button"
            class="docx-editor-vue__floating-comment"
            :style="{ top: floatingCommentBtn.top + 'px', left: floatingCommentBtn.left + 'px' }"
            :title="t('comments.addComment')"
            @mousedown.prevent.stop="handleStartAddComment"
          >
            <MaterialSymbol name="add_comment" :size="16" />
          </button>

          <!-- Table quick-action "+" button — appears on hover near a
             table edge. Hovering the button cancels the hide-debounce
             so the user can actually reach it. -->
          <button
            v-if="tableInsertButton && !readOnly"
            type="button"
            class="docx-editor-vue__table-insert-btn"
            :style="{
              left: tableInsertButton.x + 'px',
              top: tableInsertButton.y + 'px',
            }"
            :title="
              tableInsertButton.type === 'row' ? 'Insert row below' : 'Insert column to the right'
            "
            :aria-label="
              tableInsertButton.type === 'row' ? 'Insert row below' : 'Insert column to the right'
            "
            @mousedown="handleTableInsertClick"
            @mouseenter="clearTableInsertTimer"
            @mouseleave="tableInsertButton = null"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M6 1v10M1 6h10"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              />
            </svg>
          </button>

          <SidebarChromeOverlay
            :overlay-mode="sidebarOverlayMode"
            :is-open="sidebarOpen"
            :item-ids="sidebarItemIds"
            :active-item-id="activeSidebarItem"
            :pages-container="pagesRef"
            @close="showSidebar = false"
          />

          <!-- Hyperlink popup — lives inside the scroll container so it
               moves with the link on scroll for free (position: absolute
               inside the pages-viewport, no JS scroll listener). -->
          <HyperlinkPopup
            :data="hyperlinkPopupData"
            :read-only="readOnly"
            @navigate="handleHyperlinkPopupNavigate"
            @copy="hyperlinkPopupData = null"
            @edit="handleHyperlinkPopupEdit"
            @remove="handleHyperlinkPopupRemove"
            @close="hyperlinkPopupData = null"
          />
        </div>

        <OutlineToggleButton
          v-if="!showOutline && showOutlineButton"
          :left-offset="showRuler ? 12 + 20 : 12"
          :top-px="showRuler ? 24 + 30 : 24"
          @toggle="handleToggleOutline"
        />

        <PageIndicator
          v-if="scrollPageInfo.totalPages > 1"
          :current-page="scrollPageInfo.currentPage"
          :total-pages="scrollPageInfo.totalPages"
          :visible="scrollPageInfo.visible"
        />

        <DocumentOutline
          :is-open="showOutline"
          :headings="outlineHeadings"
          :left-offset="showRuler ? 12 + 20 : 12"
          :top-px="showRuler ? 24 + 30 : 24"
          @close="showOutline = false"
          @navigate="handleOutlineNavigate"
        />

        <!-- Agent panel (right-side dock) — always mounted when the prop is
             set so chat state survives close/reopen. `closed={!agentPanelOpen}`
             drives the slide / fade. Mirrors React's DocxEditorShell. -->
        <LocalizedAgentPanel
          v-if="agentPanel"
          :agent-panel="agentPanel"
          :closed="!agentPanelOpen"
          @close="setAgentPanelOpen(false)"
        />
      </div>
    </div>

    <!-- Hidden file picker for File > Open (mirrors React DocxEditor's
         `docxInputRef`). Host slots can still expose their own button
         (e.g. examples/vue/src/App.vue's title-bar-right `Open`). -->
    <input
      ref="docxInputRef"
      type="file"
      accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      style="display: none"
      @change="handleDocxFileChange"
    />
    <!-- Hidden image picker for Insert > Image (direct insert, no dialog). -->
    <input
      ref="imageInputRef"
      type="file"
      accept="image/*"
      style="display: none"
      @change="handleImageFileChange"
    />

    <DocxEditorOverlays
      :read-only="readOnly"
      :context-menu="contextMenu"
      :image-context-menu="imageContextMenu"
      :image-context-menu-text-actions="imageContextMenuTextActions"
      :can-open-image-properties="!!selectedImage"
      @context-menu-action="handleContextMenuAction"
      @close-context-menu="contextMenu.isOpen = false"
      @image-wrap-select="handleImageWrapSelect"
      @close-image-context-menu="imageContextMenu = null"
      @open-image-properties="showImageProperties = true"
    />
  </div>
</template>

<script setup lang="ts">
import {
  ref,
  shallowRef,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
  nextTick,
  type CSSProperties,
} from 'vue';
import type { EditorView } from 'prosemirror-view';
import { TextSelection } from 'prosemirror-state';
import { getSelectionInfo as getSelectionInfoImpl } from '../utils/refApiQueries';
import { extractSelectionState } from '@xcrong/docx-editor-core/prosemirror';
import {
  nearestHfHostEl,
  resolveHfOverlay,
  type HfCaretRect,
  type HfSelectionRect,
} from '../utils/domQueries';
import Toolbar from './Toolbar.vue';
import TableToolbar from './ui/TableToolbar.vue';
import DecorationLayer from './DecorationLayer.vue';
import ImageSelectionOverlay from './ImageSelectionOverlay.vue';
import DocumentOutline from './DocumentOutline.vue';
import OutlineToggleButton from './OutlineToggleButton.vue';
import UnifiedSidebar from './UnifiedSidebar.vue';
import CommentMarginMarkers from './CommentMarginMarkers.vue';
import SidebarChromeOverlay from './SidebarChromeOverlay.vue';
import MaterialSymbol from './ui/MaterialSymbol.vue';
import PageIndicator from './PageIndicator.vue';
import InlineHeaderFooterEditor from './InlineHeaderFooterEditor.vue';
import ContentControlWidgets from './ContentControlWidgets.vue';
import HorizontalRuler from './ui/HorizontalRuler.vue';
import VerticalRuler from './ui/VerticalRuler.vue';
import DocxEditorMenuBar from './DocxEditor/DocxEditorMenuBar.vue';
import DocxEditorDialogs from './DocxEditor/DocxEditorDialogs.vue';
import DocxEditorOverlays from './DocxEditor/DocxEditorOverlays.vue';
import { LoadingIndicatorSlot } from './DocxEditor/loadingSlot';
import { PlaceholderSlot } from './DocxEditor/placeholderSlot';
import DefaultPlaceholder from './DocxEditor/DefaultPlaceholder.vue';
import PluginOverlaysSlot from './DocxEditor/pluginOverlaysSlot';
import LocalizedAgentPanel from './DocxEditor/LocalizedAgentPanel.vue';
import HyperlinkPopup from './ui/HyperlinkPopup.vue';
import type { TrackedChangeEntry } from './sidebar/sidebarUtils';
import type { EditorMode, DocxEditorProps } from './DocxEditor/types';
import { useDocxEditor } from '../composables/useDocxEditor';
import { useZoom } from '../composables/useZoom';
import { useTableResize } from '../composables/useTableResize';
import { useFileIO } from '../composables/useFileIO';
import { useHyperlinkManagement } from '../composables/useHyperlinkManagement';
import { useFormattingActions } from '../composables/useFormattingActions';
import { usePageSetupControls } from '../composables/usePageSetupControls';
import { useWatermarkControls } from '../composables/useWatermarkControls';
import { useOutlineSidebar } from '../composables/useOutlineSidebar';
import { useOutlineVisibility } from '../composables/useOutlineVisibility';
import { useSidebarDeselect } from '../composables/useSidebarDeselect';
import { useSidebarLayout } from '../composables/useSidebarLayout';
import { useSidebarVisibility } from '../composables/useSidebarVisibility';
import { useActiveFormattingView } from '../composables/useActiveFormattingView';
import { useSidebarNavigate } from '../composables/useSidebarNavigate';
import { useKeyboardShortcuts } from '../composables/useKeyboardShortcuts';
import { provideDocxPortalClass } from '../composables/usePortalClass';
import { useCommentManagement } from '../composables/useCommentManagement';
import { useControllableComments } from '../composables/useControllableComments';
import { useHostCallbacks } from '../composables/useHostCallbacks';
import { useHostClipboardCallbacks } from '../composables/useHostClipboardCallbacks';
import { useCommentLifecycle } from '../composables/useCommentLifecycle';
import { useImageActions } from '../composables/useImageActions';
import { useContextMenus } from '../composables/useContextMenus';
import { usePagesPointer } from '../composables/usePagesPointer';
import { useSelectionSync } from '../composables/useSelectionSync';
import { useMenuActions } from '../composables/useMenuActions';
import { useDocumentLifecycle } from '../composables/useDocumentLifecycle';
import { useDocxEditorRefApi } from '../composables/useDocxEditorRefApi';
import { useControllableBoolean } from '../composables/useControllableBoolean';
import { useAgentPanelOpen } from '../composables/useAgentPanelOpen';
import type { Document } from '@xcrong/docx-editor-core/types/document';
import type { HeadingInfo } from '@xcrong/docx-editor-core/utils/headingCollector';
import { createTranslator, provideLocale } from '../i18n';
import { useColorMode } from '../composables/useColorMode';
import { useFontLifecycle } from '../composables/useFontLifecycle';
import { LayoutSelectionGate } from '@xcrong/docx-editor-core/prosemirror';
import { extractSelectionContext } from '@xcrong/docx-editor-core/prosemirror/plugins/selectionTracker';
import { createCommentIdAllocator } from '@xcrong/docx-editor-core/prosemirror/commentIdAllocator';

const props = withDefaults(defineProps<DocxEditorProps>(), {
  documentBuffer: null,
  document: null,
  showToolbar: true,
  showFileOpen: true,
  showHelpMenu: true,
  showMenuBar: true,
  showRuler: true,
  rulerUnit: 'inch',
  showMarginGuides: false,
  marginGuideColor: undefined,
  documentName: '',
  readOnly: false,
  author: 'User',
  mode: 'editing',
  // Explicit `undefined` default opts out of Vue's absent-Boolean-prop cast to
  // `false`; without it the sidebar reads as controlled-closed and never opens.
  commentsSidebarOpen: undefined,
  i18n: undefined,
  theme: null,
  colorMode: 'light',
  externalPlugins: () => [],
  pluginRenderedDomContext: undefined,
  // Explicit `undefined` default: the prop is optional content, not a Boolean.
  pluginOverlays: undefined,
  pluginSidebarItems: () => [],
  externalContent: false,
  showZoomControl: true,
  initialZoom: 1,
  toolbarExtra: undefined,
  loadingIndicator: undefined,
  placeholder: undefined,
  className: '',
  style: undefined,
  showOutline: false,
  showOutlineButton: true,
  fontFamilies: undefined,
  watermarkPresets: undefined,
  onPrint: undefined,
  onSave: undefined,
  onCopy: undefined,
  onCut: undefined,
  onPaste: undefined,
  onOpen: undefined,
  disableFindReplaceShortcuts: false,
  renderLogo: undefined,
  onDocumentNameChange: undefined,
  documentNameEditable: true,
  renderTitleBarRight: undefined,
  onFontsLoaded: undefined,
  agentPanel: undefined,
});

const emit = defineEmits<{
  (e: 'change', doc: Document): void;
  (e: 'update:document', doc: Document | null): void;
  (e: 'error', error: Error): void;
  (e: 'ready'): void;
  (e: 'rename', name: string): void;
  (e: 'menu-action', action: string): void;
  (e: 'mode-change', mode: EditorMode): void;
  (e: 'comments-sidebar-open-change', open: boolean): void;
}>();

const isDark = useColorMode(() => props.colorMode);

const editorMode = ref<EditorMode>(props.mode);
const readOnly = computed(() => props.readOnly || editorMode.value === 'viewing');
// Author for UI-created comments and tracked changes; threaded into the editor
// (suggestion-mode plugin) and the comment composables. (#720)
const authorRef = computed(() => props.author);

provideLocale(computed(() => props.i18n));
const { t } = createTranslator(computed(() => props.i18n));
// Share this `.ep-root`'s token scope + theme with <body>-teleported chrome.
provideDocxPortalClass(isDark);

const hiddenPmRef = ref<HTMLElement | null>(null);
const pagesRef = ref<HTMLElement | null>(null);
const pagesViewportRef = ref<HTMLElement | null>(null);
const stateTick = ref(0);
const contentChangeSubscribers = new Set<(document: unknown) => void>();
const selectionChangeSubscribers = new Set<(selection: unknown) => void>();
const syncCoordinator = new LayoutSelectionGate();
// Mirrors React's `pluginOverlaysStyles` (DocxEditor/internals/styles.ts):
// absolute over the pages container, no pointer capture, visible overflow so
// overlays can extend past the page edge, above painter chrome but below the
// sidebar.
const pluginOverlaysStyle: CSSProperties = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  pointerEvents: 'none',
  overflow: 'visible',
  zIndex: 8,
};
const showFindReplace = ref(false);
const showHyperlink = ref(false);
const showInsertSymbol = ref(false);
const showImageProperties = ref(false);
const showPageSetup = ref(false);
const showOutline = ref(props.showOutline);
const showKeyboardShortcuts = ref(false);
// Controlled by `commentsSidebarOpen` when set, else editor-owned; writes route
// through `onCommentsSidebarOpenChange`. Mirrors React's useControllableBoolean.
const showSidebar = useControllableBoolean(
  () => props.commentsSidebarOpen,
  (open) => emit('comments-sidebar-open-change', open)
);
// The rail is open when the comments sidebar is open OR a plugin contributes
// items — React's `sidebarOpen` is `allSidebarItems.length > 0`
// (DocxEditor.tsx:1508), so plugin-only rails still shift/reserve space.
const sidebarOpen = computed(
  () => showSidebar.value || (props.pluginSidebarItems?.length ?? 0) > 0
);
// Controlled by `agentPanel.open` when set, else editor-owned; writes notify
// `agentPanel.onOpenChange`. Mirrors React's DocxEditor agentPanel state.
const { isOpen: agentPanelOpen, setOpen: setAgentPanelOpen } = useAgentPanelOpen(
  () => props.agentPanel
);
const isAddingComment = ref(false);
const activeSidebarItem = ref<string | null>(null);
// Comment thread metadata — controlled by the `comments` prop when the host
// passes it, else editor-owned. Writes route through `onCommentsChange`. The
// payload is Document-shaped and reassigned wholesale, so the internal store is
// a shallowRef (design's shallowRef contract, Decision 5/6).
const { comments, syncComments } = useControllableComments(
  () => props.comments,
  (list) => props.onCommentsChange?.(list)
);
const trackedChanges = shallowRef<TrackedChangeEntry[]>([]);
const outlineHeadings = shallowRef<HeadingInfo[]>([]);

const {
  zoom,
  zoomPercent,
  isMinZoom,
  isMaxZoom,
  setZoom,
  zoomIn,
  zoomOut,
  handleWheel: handleZoomWheel,
  handleKeyDown: handleZoomKeyDown,
  installShortcuts: installZoomShortcuts,
  ZOOM_PRESETS,
} = useZoom(props.initialZoom);
installZoomShortcuts();

const {
  editorView,
  isReady,
  parseError,
  hasDocument,
  isLoading,
  documentFonts,
  layout,
  loadBuffer,
  loadDocument: loadParsedDocument,
  save: saveBlob,
  focus,
  destroy,
  getDocument,
  getCommands,
  reLayout,
  getHfPmView,
  getHfPmViews,
  syncHfPMs,
  setHfTransactionListener,
  setSaveCommentsProvider,
  setResolvedCommentIdsProvider,
  setDocument,
  engineAnchorPositions,
} = useDocxEditor({
  hiddenContainer: hiddenPmRef,
  pagesContainer: pagesRef,
  readOnly,
  getZoom: () => zoom.value || 1,
  getOnRenderedDomContextReady: () => props.onRenderedDomContextReady,
  externalPlugins: props.externalPlugins,
  syncCoordinator,
  editorMode,
  author: authorRef,
  onChange: (doc) => {
    emit('change', doc);
    emit('update:document', doc);
    props.onChange?.(doc);
    contentChangeSubscribers.forEach((listener) => listener(doc));
  },
  onError: (err) => {
    emit('error', err);
    props.onError?.(err);
  },
  onSelectionUpdate: () => {
    stateTick.value++;
    // The overlay repaint is intentionally NOT called here — it's driven via
    // the `syncCoordinator.onRender` registration below so it paints against
    // current DOM. Painting synchronously here resolves the caret against the
    // not-yet-repainted DOM and the caret vanishes until the next click (#736).
    const view = editorView.value;
    // The prop mirrors React's `onSelectionChange`, which delivers a
    // `SelectionState` (formatting/style snapshot). The ref-API subscribers
    // keep Vue's existing `SelectionInfo` payload — a separate surface.
    props.onSelectionChange?.(view ? extractSelectionState(view.state) : null);
    const selection = getSelectionInfoImpl(view);
    selectionChangeSubscribers.forEach((listener) => listener(selection));
  },
});

// Save path reads the SFC-owned comment list through the engine host.
setSaveCommentsProvider(() => comments.value);

// Empty state gate: no document source supplied (neither `document` nor
// `documentBuffer`), no load in flight, and nothing loaded. A supplied source
// keeps the loading branch until its parse settles (success → ready, failure →
// parseError). Mirrors React's `!history.state` placeholder branch.
const hasDocumentSource = computed(
  () => props.document != null || props.documentBuffer != null
);
const showEmptyState = computed(
  () => !hasDocument.value && !isLoading.value && !hasDocumentSource.value
);

// Host-facing comment callbacks + onEditorViewReady wiring (the `onComment*` /
// `onEditorViewReady` props), threaded into the comment composables below.
const { commentCallbacks } = useHostCallbacks(props, editorView);
// The clipboard props (`onCopy` / `onCut` / `onPaste`) fire from the content
// containers' clipboard events (#195, #196, #198).
useHostClipboardCallbacks({ props, containers: [hiddenPmRef, pagesRef] });
// ─── Document-state derived computed refs ─────────────────────────────────
// Active section's properties drive the horizontal ruler (margins + indents).
// React reads `package.document.finalSectionProperties` for the same purpose;
// fall back to the first section's properties for older parses.
const currentSectionProps = computed(() => {
  void stateTick.value;
  const doc = getDocument();
  if (!doc?.package?.document) return null;
  const body = doc.package.document;
  return body.finalSectionProperties ?? body.sections?.[0]?.properties ?? null;
});

// Active paragraph's indents/tab stops, so the ruler handles track the
// selection like React's. Read from the same extractSelectionContext the
// toolbar uses; recomputed on every selection/transaction via stateTick.
const rulerIndents = computed(() => {
  void stateTick.value;
  const view = editorView.value;
  const pf = view ? extractSelectionContext(view.state).paragraphFormatting : {};
  return {
    indentLeft: pf.indentLeft ?? 0,
    indentRight: pf.indentRight ?? 0,
    firstLineIndent: pf.indentFirstLine ?? 0,
    hangingIndent: pf.hangingIndent ?? false,
    tabStops: pf.tabs ?? null,
  };
});

const documentTheme = computed(() => {
  void stateTick.value;
  return getDocument()?.package?.theme ?? props.theme ?? null;
});

// Style definitions (docDefaults included) for the picker + font fallback.
const styleDefinitions = computed(() => {
  void stateTick.value;
  return getDocument()?.package?.styles ?? undefined;
});
// HF caret + drag-selection overlay for the painted header/footer (mirror of
// React's `applyHfOverlay`); details live in `../utils/domQueries`.
const hfCaretRect = ref<HfCaretRect | null>(null);
const hfSelectionRects = ref<HfSelectionRect[]>([]);
function applyHfOverlay(
  view: EditorView,
  position: 'header' | 'footer',
  hostEl?: HTMLElement | null
) {
  const container = pagesRef.value;
  if (!container) {
    clearHfOverlay();
    return;
  }
  const overlay = resolveHfOverlay(
    container,
    view,
    position,
    zoom.value || 1,
    document,
    hostEl ?? null
  );
  hfCaretRect.value = overlay.caret;
  hfSelectionRects.value = overlay.selection;
}
function clearHfOverlay() {
  hfCaretRect.value = null;
  hfSelectionRects.value = [];
}

useFontLifecycle(
  () => props.fonts,
  (err) => {
    emit('error', err);
    props.onError?.(err);
  },
  () => props.onFontsLoaded
);

const activeFormattingView = useActiveFormattingView({
  getHfEdit: () => hfEdit.value, // Deferred: `hfEdit` destructured later (#749).
  getHfPmView,
  editorView,
});

// Registered in onMounted because `hfEdit` is destructured later in this script setup (TDZ).
onMounted(() => {
  setHfTransactionListener((_rId, view) => {
    // Re-derive toolbar state against the HF selection (incl. selection-only
    // moves the HF dispatch never reports to stateTick) — parity with React (#749).
    stateTick.value++;
    // Defer a frame so the painter repaints, then re-measure the painted HF rect.
    requestAnimationFrame(() => {
      const edit = hfEdit.value;
      if (!edit) return;
      applyHfOverlay(view, edit.position, edit.hostEl);
      const hfEl = nearestHfHostEl(edit.position, edit.hostEl);
      const viewport = pagesViewportRef.value;
      if (!hfEl || !viewport) return;
      const el = hfEl.getBoundingClientRect();
      const vp = viewport.getBoundingClientRect();
      const z = zoom.value || 1;
      hfEdit.value = {
        ...edit,
        targetRect: {
          top: (el.top - vp.top + viewport.scrollTop) / z,
          left: (el.left - vp.left + viewport.scrollLeft) / z,
          width: el.width / z,
          height: el.height / z,
        },
      };
    });
  });
  watch(
    () => hfEdit.value,
    (e) => {
      if (!e) {
        clearHfOverlay();
        return;
      }
      // Collapse body PM selection + blur the body view so the user doesn't
      // see two carets (body + header) at once and stray keystrokes can't
      // land in the body before the HF view reclaims focus.
      const view = editorView.value;
      if (view) {
        try {
          const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, 0));
          view.dispatch(tr);
        } catch {
          // selection may be invalid mid-transition; overlay is gated on
          // `isHfEditing` so the body caret stays hidden anyway.
        }
        (view.dom as HTMLElement).blur?.();
      }
      // Force the selection overlay to re-render so the body caret disappears.
      selectionSync.updateSelectionOverlay();
    }
  );

  // HF caret uses position:fixed — recompute on scroll/resize so it follows the painted span.
  let rafScroll = 0;
  function onHfScroll() {
    if (!hfEdit.value || rafScroll) return;
    rafScroll = requestAnimationFrame(() => {
      rafScroll = 0;
      const hf = hfEdit.value;
      if (!hf?.headerFooter) return;
      const view = getHfPmView(hf.headerFooter);
      if (view) applyHfOverlay(view, hf.position, hf.hostEl);
    });
  }
  window.addEventListener('scroll', onHfScroll, true);
  window.addEventListener('resize', onHfScroll);
  onBeforeUnmount(() => {
    if (rafScroll) cancelAnimationFrame(rafScroll);
    window.removeEventListener('scroll', onHfScroll, true);
    window.removeEventListener('resize', onHfScroll);
  });
});

// Sidebar-aware layout (shift/ruler/min-width; overlay keeps page centered).
const { minLayoutWidth, pagesContainerStyle, rulerRowStyle, pageWidthPx } = useSidebarLayout({
  showSidebar: sidebarOpen,
  sidebarOverlayMode: () => sidebarOverlayMode.value,
  showOutline,
  showOutlineButton: () => props.showOutlineButton,
  showRuler: () => props.showRuler,
  zoom,
  stateTick,
  getDocument,
  currentSectionPageWidthTwips: computed(() => currentSectionProps.value?.pageWidth),
});

const resolvedCommentIds = computed(
  () => new Set(comments.value.filter((c) => c.parentId == null && c.done).map((c) => c.id))
);
// Highlight rendering reads the resolved set through the engine host.
// Repaint when it changes: resolving leaks no PM transaction, so without
// this the stale highlight sticks (mirrors React's resolvedKey effect).
// The key is a content string, not the Set itself: `extractCommentsAndChanges`
// reassigns `comments` (fresh array + fresh Set) on every PM transaction,
// including selection-only ones, so watching the Set identity would relayout
// on every click — the repaint replaces the painted anchor between mousedown
// and mouseup and the browser suppresses the click (#88: internal links and
// external-link popups never fired in Vue).
setResolvedCommentIdsProvider(() => resolvedCommentIds.value);
const resolvedCommentIdsKey = computed(() =>
  [...resolvedCommentIds.value].sort((a, b) => a - b).join(',')
);
watch(resolvedCommentIdsKey, () => reLayout());

const bookmarkOptions = computed(() => {
  void stateTick.value;
  const view = editorView.value;
  if (!view) return [];
  const seen = new Set<string>();
  const options: Array<{ name: string; label?: string }> = [];
  view.state.doc.descendants((node) => {
    const bookmarks = node.attrs?.bookmarks as Array<{ name?: string }> | undefined;
    if (!bookmarks) return true;
    for (const bookmark of bookmarks) {
      const name = bookmark.name;
      if (!name || name.startsWith('_') || seen.has(name)) continue;
      seen.add(name);
      options.push({ name, label: name });
    }
    return true;
  });
  return options.sort((a, b) => a.name.localeCompare(b.name));
});

// One comment/revision ID allocator per editor instance (monotonic, no reuse),
// shared by the comment lifecycle and management composables so comment and
// tracked-change IDs never collide.
const commentIdAllocator = createCommentIdAllocator();

// Comment lifecycle: declared before useFileIO so IO can call extractCommentsAndChanges.
const {
  floatingCommentBtn,
  pendingCommentRange,
  addCommentYPosition,
  sidebarAutoOpenedRef,
  extractCommentsAndChanges,
  handleAddComment,
  handleCancelAddComment,
  handleStartAddComment,
  handleMarkerClick,
} = useCommentLifecycle({
  editorView,
  getDocument,
  comments,
  syncComments,
  trackedChanges,
  resolvedCommentIds,
  activeSidebarItem,
  showSidebar,
  isAddingComment,
  readOnly,
  zoom,
  stateTick,
  pagesRef,
  pagesViewportRef,
  emit,
  commentIdAllocator,
  author: authorRef,
  commentCallbacks,
  getHfPmViews,
});

// Sidebar visibility + overlay mode (1.5; layout reads it via getter, order TDZ-safe).
const { sidebarOverlayMode, handleToggleSidebar } = useSidebarVisibility({
  showSidebar,
  extractCommentsAndChanges,
});

const {
  docxInputRef,
  imageInputRef,
  handleImageFileChange,
  handleDocxFileChange,
  handleDocumentNameChange,
  downloadCurrentDocument,
  loadDocumentBuffer,
  loadDocument,
  save,
} = useFileIO({
  loadBuffer,
  onOpen: props.onOpen,
  // Resolve `props.onSave` at call time so a host that swaps the callback (or
  // passes an inline arrow) is honored rather than pinned at setup.
  onSave: (buffer) => props.onSave?.(buffer),
  loadParsedDocument,
  getDocument,
  saveBlob,
  extractCommentsAndChanges,
  emit,
  documentName: () => props.documentName,
  onDocumentNameChange: props.onDocumentNameChange,
  getActiveView: () => activeFormattingView.value,
  nextTick,
});

const {
  hyperlinkPopupData,
  handleHyperlinkSubmit,
  handleHyperlinkRemove,
  handleHyperlinkPopupNavigate,
  handleHyperlinkPopupEdit,
  handleHyperlinkPopupRemove,
} = useHyperlinkManagement({
  editorView,
  getCommands,
  // Deferred: `navigateToBookmark` is returned by `usePagesPointer` below,
  // which itself consumes `hyperlinkPopupData` — this arrow only resolves
  // the binding when a popup action fires, long after setup completes.
  navigateToBookmark: (name: string) => navigateToBookmark(name),
});

const {
  handleClearFormatting,
  handleApplyStyle,
  handleInsertPageBreak,
  handleInsertSectionBreakNextPage,
  handleInsertSectionBreakContinuous,
  handleInsertSymbol,
  applyFormatting,
  setParagraphStyle,
  insertBreak,
} = useFormattingActions({ editorView, activeView: activeFormattingView, getDocument });

const {
  handlePageSetupApply,
  handleLeftMarginChange,
  handleRightMarginChange,
  handleTopMarginChange,
  handleBottomMarginChange,
  handleIndentLeftChange,
  handleIndentRightChange,
  handleFirstLineIndentChange,
  handleTabStopRemove,
} = usePageSetupControls({ editorView, getDocument, readOnly, stateTick, reLayout, emit });

const { showWatermark, currentWatermark, handleWatermarkApply } = useWatermarkControls({
  editorView,
  readOnly,
  stateTick,
});

const { handleToggleOutline } = useOutlineVisibility({
  editorView,
  showOutline,
  outlineHeadings,
});

const { handleOutlineNavigate } = useOutlineSidebar({
  editorView,
  // Deferred closure (TDZ-safe).
  scrollToVisiblePosition: (pmPos: number) => scrollVisiblePositionIntoView(pmPos),
});

const { handleEditorScrollMouseDown } = useSidebarDeselect({ activeSidebarItem }); // Outside-click collapses the expanded card.

useKeyboardShortcuts({
  showKeyboardShortcuts,
  showFindReplace,
  showHyperlink,
  handleZoomKeyDown,
  disableFindReplaceShortcuts: () => props.disableFindReplaceShortcuts,
  showFileOpen: () => props.showFileOpen,
  onOpenDocument: () => docxInputRef.value?.click(),
});

const {
  addComment,
  replyToComment,
  resolveComment,
  proposeChange,
  handleCommentReply,
  handleCommentResolve,
  handleCommentUnresolve,
  handleCommentDelete,
  handleAcceptChange,
  handleRejectChange,
  handleAcceptChangeById,
  handleRejectChangeById,
  handleReviewAcceptAll,
  handleReviewRejectAll,
  handleReviewNavigate,
  handleReviewAcceptAtCursor,
  handleReviewRejectAtCursor,
  handleTrackedChangeReply,
} = useCommentManagement({
  editorView,
  getDocument,
  comments,
  trackedChanges,
  showSidebar,
  isAddingComment,
  pendingCommentRange,
  contentChangeSubscribers,
  extractCommentsAndChanges,
  emit,
  commentIdAllocator,
  author: authorRef,
  commentCallbacks,
  getHfPmViews,
  // Deferred closures (TDZ-safe: invoked on click, long after setup).
  scrollToVisiblePosition: (pmPos: number) => scrollVisiblePositionIntoView(pmPos),
  getActiveView: () => activeFormattingView.value,
});

// Composable order (TDZ-sensitive): useImageActions → usePagesPointer → useContextMenus → useSelectionSync → useDocxEditorRefApi.
const {
  selectedImage,
  imageInteracting,
  imageToolbarContext,
  handleToolbarImageWrap,
  handleImageTransform,
} = useImageActions({ editorView, zoom, stateTick, getCommands });

const tableResize = useTableResize();
let tableResizeCleanup: (() => void) | null = null;

const {
  tableInsertButton,
  hfEdit,
  scrollPageInfo,
  resolvePos,
  setPmSelection,
  scrollVisiblePositionIntoView,
  navigateToBookmark,
  handlePagesMouseDown,
  handlePagesMouseMove,
  handlePagesClick,
  handlePagesDoubleClick,
  handleTableInsertClick,
  clearTableInsertTimer,
  handleHfSave,
  handleHfRemove,
} = usePagesPointer({
  editorView,
  pagesRef,
  pagesViewportRef,
  selectedImage,
  imageInteracting,
  hyperlinkPopupData,
  readOnly,
  zoom,
  layout,
  tableResize,
  getCommands,
  getDocument,
  reLayout,
  emit,
  clearOverlay,
  syncHfPMs,
  getHfPmView,
  setDocument,
});

// Card → document navigation + leader-line ids (4.x/5.1; deferred closure).
const { handleSidebarNavigate, sidebarItemIds } = useSidebarNavigate({
  editorView,
  scrollToVisiblePosition: (pmPos: number) => scrollVisiblePositionIntoView(pmPos),
  comments,
  trackedChanges,
  isAddingComment,
  addCommentYPosition,
});

const {
  contextMenu,
  imageContextMenu,
  imageContextMenuTextActions,
  handleContextMenu,
  handleSelectedImageContextMenu,
  handleImageWrapSelect,
  handleContextMenuAction,
} = useContextMenus({
  editorView,
  selectedImage,
  zoom,
  showImageProperties,
  getCommands,
  clearOverlay,
  setPmSelection,
  resolvePos,
  openHyperlinkDialog: () => void (showHyperlink.value = true),
  startAddComment: handleStartAddComment,
  navigateToBookmark,
  // Image copy/cut write the clipboard via `navigator.clipboard.write`, and the
  // image / plain-text paste branches insert through a transaction, so none of
  // them reach the container listener `useHostClipboardCallbacks` installs
  // (#195, #196, #198). Rich-HTML paste re-dispatches a synthetic `paste`
  // event, which that listener reports — the prop fires exactly once.
  onCopy: () => props.onCopy?.(),
  onCut: () => props.onCut?.(),
  onPaste: () => props.onPaste?.(),
});

const { handleMenuAction, handleMenuTableInsert } = useMenuActions({
  editorView,
  getCommands,
  docxInputRef,
  imageInputRef,
  showPageSetup,
  showWatermark,
  showHyperlink,
  showInsertSymbol,
  showKeyboardShortcuts,
  handleClearFormatting,
  handleInsertPageBreak,
  handleInsertSectionBreakNextPage,
  handleInsertSectionBreakContinuous,
  handleToggleOutline,
  handleToggleSidebar,
  downloadCurrentDocument,
  emit,
});

useDocumentLifecycle({
  documentBuffer: () => props.documentBuffer,
  document: () => props.document,
  externalContent: () => props.externalContent,
  loadDocumentBuffer,
  loadDocument,
  sidebarAutoOpenedRef,
});

const getEditorViewForDecorations = () => editorView.value;
const getPagesContainerForDecorations = () => pagesRef.value;

watch(
  () => props.mode,
  (mode) => {
    if (mode && mode !== editorMode.value) editorMode.value = mode;
  }
);

watch(
  () => props.showOutline,
  (next) => {
    showOutline.value = !!next;
  }
);

function setEditorMode(mode: EditorMode) {
  if (editorMode.value === mode) return;
  editorMode.value = mode;
  emit('mode-change', mode);
}

onMounted(() => {
  tableResizeCleanup = tableResize.install();
});

onBeforeUnmount(() => {
  tableResizeCleanup?.();
});

// Selection & caret overlay — useSelectionSync owns the implementation.
// These wrappers MUST stay hoisted `function` declarations: `useDocxEditor`
// (above) closes over `updateSelectionOverlay` by name and runs before
// `useSelectionSync`, so a `const` form would TDZ-crash; hoisting resolves
// it at call time, after `selectionSync` exists.

function clearOverlay() {
  selectionSync.clearOverlay();
}

function updateSelectionOverlay() {
  selectionSync.updateSelectionOverlay();
}

const isHfEditing = computed(() => hfEdit.value !== null);
const selectionSync = useSelectionSync({
  editorView,
  hiddenContainer: hiddenPmRef,
  pagesRef,
  zoom,
  selectedImage,
  isHfEditing,
  imageInteracting,
});

// Drive the overlay through the layout gate (mirrors DecorationLayer): the
// `requestRender` in `dispatchTransaction` runs this immediately for
// selection-only moves or defers it until `onLayoutComplete` after a doc edit
// repaints, so the caret always lands on current DOM (#736). The eager call
// paints the initial caret (the editor's own `requestRender` ran before this).
const stopSelectionRender = syncCoordinator.onRender(() => updateSelectionOverlay());
updateSelectionOverlay();

onBeforeUnmount(() => {
  stopSelectionRender();
  clearOverlay();
});

// Ref-API assembly — single source of truth for the surface
// described by `DocxEditorRef`. `satisfies DocxEditorRef` lives
// inside `useDocxEditorRefApi` so signature drift is caught at
// composable-build time.
const { exposed } = useDocxEditorRefApi({
  editorView,
  layout,
  pagesRef,
  pagesViewportRef,
  zoom,
  comments,
  focus,
  destroy,
  getDocument,
  setZoom,
  save,
  loadDocument,
  loadDocumentBuffer,
  addComment,
  replyToComment,
  resolveComment,
  proposeChange,
  applyFormatting,
  setParagraphStyle,
  insertBreak,
  scrollVisiblePositionIntoView,
  contentChangeSubscribers,
  selectionChangeSubscribers,
  onPrint: props.onPrint,
});
defineExpose(exposed);
</script>
<style src="./DocxEditor.css"></style>
