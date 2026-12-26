/**
 * Header/footer caret + drag-selection overlay, plus the HF transaction
 * plumbing that keeps it in sync.
 *
 * Extracted from `DocxEditor.vue` (which sits at the eslint max-lines cap) —
 * behavior is unchanged: the HF view's dispatch bumps `stateTick`, re-measures
 * the painted HF rect a frame later, and a fixed-position caret follows the
 * painted span on scroll/resize. Mirror of React's `applyHfOverlay`.
 */

import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import type { EditorView } from 'prosemirror-view';
import { TextSelection } from 'prosemirror-state';
import {
  nearestHfHostEl,
  resolveHfOverlay,
  type HfCaretRect,
  type HfSelectionRect,
} from '../utils/domQueries';
import type { HfEditState } from './usePagesPointer';

export interface UseHfOverlayOptions {
  editorView: Ref<EditorView | null>;
  pagesRef: Ref<HTMLElement | null>;
  pagesViewportRef: Ref<HTMLElement | null>;
  zoom: Ref<number>;
  stateTick: Ref<number>;
  /** The HF edit session (owned by `usePagesPointer`; `null` when not editing). */
  hfEdit: Ref<HfEditState | null>;
  /** `useDocxEditor` handle — resolves the persistent HF view for an rId'd HF part. */
  getHfPmView: (headerFooter: NonNullable<HfEditState['headerFooter']>) => EditorView | null;
  /** `useDocxEditor` handle — subscribes to HF transactions. */
  setHfTransactionListener: (listener: (rId: string, view: EditorView) => void) => void;
  /** Repaint the body selection overlay (hides the body caret while editing HF). */
  updateSelectionOverlay: () => void;
}

export interface UseHfOverlayReturn {
  hfCaretRect: Ref<HfCaretRect | null>;
  hfSelectionRects: Ref<HfSelectionRect[]>;
  applyHfOverlay: (
    view: EditorView,
    position: 'header' | 'footer',
    hostEl?: HTMLElement | null
  ) => void;
  clearHfOverlay: () => void;
}

export function useHfOverlay(opts: UseHfOverlayOptions): UseHfOverlayReturn {
  const hfCaretRect = ref<HfCaretRect | null>(null);
  const hfSelectionRects = ref<HfSelectionRect[]>([]);

  function applyHfOverlay(
    view: EditorView,
    position: 'header' | 'footer',
    hostEl?: HTMLElement | null
  ) {
    const container = opts.pagesRef.value;
    if (!container) {
      clearHfOverlay();
      return;
    }
    const overlay = resolveHfOverlay(
      container,
      view,
      position,
      opts.zoom.value || 1,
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

  // Registered in onMounted so the option bag's deferred bindings (`hfEdit`,
  // `updateSelectionOverlay`) resolve long after setup, avoiding TDZ.
  onMounted(() => {
    opts.setHfTransactionListener((_rId, view) => {
      // Re-derive toolbar state against the HF selection (incl. selection-only
      // moves the HF dispatch never reports to stateTick) — parity with React (#749).
      opts.stateTick.value++;
      // Defer a frame so the painter repaints, then re-measure the painted HF rect.
      requestAnimationFrame(() => {
        const edit = opts.hfEdit.value;
        if (!edit) return;
        applyHfOverlay(view, edit.position, edit.hostEl);
        const hfEl = nearestHfHostEl(edit.position, edit.hostEl);
        const viewport = opts.pagesViewportRef.value;
        if (!hfEl || !viewport) return;
        const el = hfEl.getBoundingClientRect();
        const vp = viewport.getBoundingClientRect();
        const z = opts.zoom.value || 1;
        opts.hfEdit.value = {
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
      () => opts.hfEdit.value,
      (edit) => {
        if (!edit) {
          clearHfOverlay();
          return;
        }
        // Collapse body PM selection + blur the body view so the user doesn't
        // see two carets (body + header) at once and stray keystrokes can't
        // land in the body before the HF view reclaims focus.
        const view = opts.editorView.value;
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
        opts.updateSelectionOverlay();
      }
    );

    // HF caret uses position:fixed — recompute on scroll/resize so it follows the painted span.
    let rafScroll = 0;
    function onHfScroll() {
      if (!opts.hfEdit.value || rafScroll) return;
      rafScroll = requestAnimationFrame(() => {
        rafScroll = 0;
        const hf = opts.hfEdit.value;
        if (!hf?.headerFooter) return;
        const view = opts.getHfPmView(hf.headerFooter);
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

  return { hfCaretRect, hfSelectionRects, applyHfOverlay, clearHfOverlay };
}
