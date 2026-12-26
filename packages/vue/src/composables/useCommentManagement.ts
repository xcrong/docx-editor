/**
 * Comments + tracked-changes composable — owns the action handlers
 * that mutate the document (addComment, replyToComment, resolveComment,
 * proposeChange, the sidebar handle* wrappers, accept/reject tracked
 * changes). Does NOT own the `comments` / `trackedChanges` refs or the
 * floating-comment-button recompute logic — those stay in the parent
 * because they're read from multiple cluster boundaries (sidebar,
 * margin markers, computed). The parent threads its refs into this
 * composable as inputs.
 */

import { unref, type MaybeRef, type Ref } from 'vue';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Comment, Document } from '@xcrong/docx-editor-core/types/document';
import {
  acceptChange,
  rejectChange,
  acceptChangeById,
  rejectChangeById,
  acceptAllChanges,
  rejectAllChanges,
  findNextChange,
  findPreviousChange,
} from '@xcrong/docx-editor-core/prosemirror/commands';
import { findViewOwningRevision } from '@xcrong/docx-editor-core/prosemirror/utils/extractTrackedChanges';
import {
  addCommentToRange,
  applyProposedChange,
  createComment as createCommentCore,
} from '@xcrong/docx-editor-core/prosemirror/commentOps';
import {
  seedCommentAllocator,
  type CommentIdAllocator,
} from '@xcrong/docx-editor-core/prosemirror/commentIdAllocator';
import type { TrackedChangeEntry } from '../components/sidebar/sidebarUtils';

/**
 * Host-facing comment lifecycle callbacks (the granular `onComment*` props).
 * Shared with `useCommentLifecycle`. Each fires on the matching UI action; the
 * full-array `onCommentsChange` notification is wired to the `comments` ref
 * itself (see `useControllableComments`), so every mutation reports there —
 * including the ones that never reach these granular callbacks.
 */
export interface CommentCallbacks {
  onCommentAdd?: (comment: Comment) => void;
  onCommentResolve?: (comment: Comment) => void;
  onCommentDelete?: (comment: Comment) => void;
  onCommentReply?: (reply: Comment, parent: Comment) => void;
}

export interface UseCommentManagementOptions {
  editorView: Ref<EditorView | null>;
  getDocument: () => Document | null;
  comments: Ref<Comment[]>;
  trackedChanges: Ref<TrackedChangeEntry[]>;
  showSidebar: Ref<boolean>;
  isAddingComment: Ref<boolean>;
  pendingCommentRange: Ref<{ from: number; to: number } | null>;
  contentChangeSubscribers: Set<(document: unknown) => void>;
  extractCommentsAndChanges: () => void;
  emit: (event: string, ...args: unknown[]) => void;
  /**
   * Per-editor-instance monotonic ID allocator, shared with
   * `useCommentLifecycle` so comment and tracked-change IDs never collide.
   */
  commentIdAllocator: CommentIdAllocator;
  /** Author name for UI-created replies/changes (the `author` prop). */
  author?: MaybeRef<string>;
  /** Host-facing comment lifecycle callbacks (the `onComment*` props). */
  commentCallbacks?: CommentCallbacks;
  /** Get all active header/footer ProseMirror EditorViews. */
  getHfPmViews?: () => Map<string, EditorView>;
  /** Scroll the visible pages viewport to a PM position (review prev/next). */
  scrollToVisiblePosition?: (pmPos: number) => void;
  /**
   * Active editor view for review actions (HF view when header/footer is
   * being edited, else body) — mirrors React's `getActiveEditorView`.
   * Falls back to `editorView` when omitted.
   */
  getActiveView?: () => EditorView | null;
}

export function useCommentManagement(opts: UseCommentManagementOptions) {
  /** Current author name for UI-created comments/changes, defaulting to 'User'. */
  const resolveAuthor = () => unref(opts.author) ?? 'User';

  /**
   * Publish the next comment array: mirror it into the document model and write
   * it through the `comments` ref (the `comments` prop when the host controls
   * it, else editor-owned state), which emits `onCommentsChange`.
   *
   * Mutations derive their next array from the current comment list rather than
   * from the document's copy, so threads that live only in host-owned metadata
   * are never dropped by an edit.
   */
  function commitComments(next: Comment[]) {
    const doc = opts.getDocument();
    if (doc?.package?.document) doc.package.document.comments = next;
    opts.comments.value = next;
  }

  /** Seed the shared allocator above every ID currently in the document. */
  function seedAllocator() {
    // Seed above the controlled (`comments` prop) list as well: a thread can
    // exist only in host-owned metadata, and reusing its id would corrupt the
    // shared comment/revision id space.
    seedCommentAllocator(
      opts.commentIdAllocator,
      [...(opts.getDocument()?.package?.document?.comments ?? []), ...opts.comments.value],
      opts.editorView.value
    );
  }

  function createComment(text: string, author: string, parentId?: number): Comment {
    seedAllocator();
    return createCommentCore(opts.commentIdAllocator, text, author, parentId);
  }

  function addComment(options: {
    paraId: string;
    text: string;
    author: string;
    search?: string;
  }): number | null {
    const doc = opts.getDocument();
    const view = opts.editorView.value;
    if (!doc?.package?.document || !view) return null;

    seedAllocator();
    const comment = addCommentToRange(view, options, opts.commentIdAllocator);
    if (!comment) return null;

    commitComments([...opts.comments.value, comment]);
    opts.showSidebar.value = true;
    opts.emit('change', doc);
    opts.contentChangeSubscribers.forEach((listener) => listener(doc));
    return comment.id;
  }

  // replyToComment / resolveComment are shared by the UI handlers and the
  // ref-API. Like React, they fire `onCommentsChange` (via commitComments) but
  // NOT the granular `onCommentReply` / `onCommentResolve` — those are UI-only
  // and fired by handleCommentReply / handleCommentResolve below.
  function replyToComment(commentId: number, text: string, author: string): number | null {
    const doc = opts.getDocument();
    if (!doc?.package?.document) return null;
    if (!opts.comments.value.some((comment) => comment.id === commentId)) return null;
    const reply = createComment(text, author, commentId);
    commitComments([...opts.comments.value, reply]);
    opts.emit('change', doc);
    opts.contentChangeSubscribers.forEach((listener) => listener(doc));
    return reply.id;
  }

  function resolveComment(commentId: number): void {
    const doc = opts.getDocument();
    if (!doc?.package?.document) return;
    if (!opts.comments.value.some((item) => item.id === commentId)) return;
    commitComments(
      opts.comments.value.map((item) => (item.id === commentId ? { ...item, done: true } : item))
    );
    opts.emit('change', doc);
    opts.contentChangeSubscribers.forEach((listener) => listener(doc));
  }

  function proposeChange(options: {
    paraId: string;
    search: string;
    replaceWith: string;
    author: string;
  }): boolean {
    const view = opts.editorView.value;
    if (!view) return false;
    seedAllocator();
    const ok = applyProposedChange(view, options, opts.commentIdAllocator);
    if (ok) {
      opts.extractCommentsAndChanges();
      opts.showSidebar.value = true;
    }
    return ok;
  }

  function handleCommentReply(commentId: number, text: string) {
    const parent = opts.comments.value.find((c) => c.id === commentId);
    const replyId = replyToComment(commentId, text, resolveAuthor());
    if (replyId == null || !parent) return;
    const reply = opts.comments.value.find((c) => c.id === replyId);
    if (reply) opts.commentCallbacks?.onCommentReply?.(reply, parent);
  }

  // UI resolve wrapper: resolveComment (shared with the ref-API) fires only
  // onCommentsChange; the granular onCommentResolve is UI-only. Pass a copy so
  // the host can't mutate the live comment.
  function handleCommentResolve(commentId: number) {
    const comment = opts.comments.value.find((c) => c.id === commentId);
    resolveComment(commentId);
    if (comment) opts.commentCallbacks?.onCommentResolve?.({ ...comment, done: true });
  }

  function handleCommentUnresolve(commentId: number) {
    const doc = opts.getDocument();
    if (!doc?.package?.document) return;
    if (!opts.comments.value.some((c) => c.id === commentId)) return;
    commitComments(
      opts.comments.value.map((c) => (c.id === commentId ? { ...c, done: false } : c))
    );
    opts.emit('change', doc);
  }

  function handleCommentDelete(commentId: number) {
    const doc = opts.getDocument();
    if (!doc?.package?.document) return;
    const target = opts.comments.value.find((c) => c.id === commentId);
    commitComments(
      opts.comments.value.filter((c) => c.id !== commentId && c.parentId !== commentId)
    );
    if (target) opts.commentCallbacks?.onCommentDelete?.(target);
    opts.emit('change', doc);
  }

  function handleAcceptChange(from: number, to: number) {
    const view = opts.editorView.value;
    if (!view) return;
    acceptChange(from, to)(view.state, view.dispatch);
    opts.extractCommentsAndChanges();
    view.focus();
  }

  function handleRejectChange(from: number, to: number) {
    const view = opts.editorView.value;
    if (!view) return;
    rejectChange(from, to)(view.state, view.dispatch);
    opts.extractCommentsAndChanges();
    view.focus();
  }

  function handleAcceptChangeById(revisionId: number) {
    const targetView = findViewOwningRevision(opts.getHfPmViews?.(), revisionId);
    const view = targetView || opts.editorView.value;
    if (!view) return;
    acceptChangeById(revisionId)(view.state, view.dispatch);
    opts.extractCommentsAndChanges();
    view.focus();
  }

  function handleRejectChangeById(revisionId: number) {
    const targetView = findViewOwningRevision(opts.getHfPmViews?.(), revisionId);
    const view = targetView || opts.editorView.value;
    if (!view) return;
    rejectChangeById(revisionId)(view.state, view.dispatch);
    opts.extractCommentsAndChanges();
    view.focus();
  }

  function handleReviewAcceptAll() {
    const view = opts.getActiveView?.() ?? opts.editorView.value;
    if (!view) return;
    acceptAllChanges()(view.state, view.dispatch);
    opts.extractCommentsAndChanges();
    view.focus();
  }

  function handleReviewRejectAll() {
    const view = opts.getActiveView?.() ?? opts.editorView.value;
    if (!view) return;
    rejectAllChanges()(view.state, view.dispatch);
    opts.extractCommentsAndChanges();
    view.focus();
  }

  function handleReviewNavigate(direction: 'next' | 'prev') {
    const view = opts.getActiveView?.() ?? opts.editorView.value;
    if (!view) return;
    const { from } = view.state.selection;
    const range =
      direction === 'next'
        ? findNextChange(view.state, from)
        : findPreviousChange(view.state, from);
    if (!range) return;
    opts.scrollToVisiblePosition?.(range.from);
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, range.from, range.to))
    );
    view.focus();
  }

  function handleReviewAcceptAtCursor() {
    const view = opts.getActiveView?.() ?? opts.editorView.value;
    if (!view) return;
    const $from = view.state.selection.$from;
    // Union all mark sources: at a mark boundary $from.marks() reports the
    // right side, but a just-typed insertion sits to the left.
    const boundaryMarks = [
      ...(view.state.storedMarks ?? []),
      ...($from.nodeAfter?.marks ?? []),
      ...($from.nodeBefore?.marks ?? []),
      ...$from.marks(),
    ];
    for (const mark of boundaryMarks) {
      if (
        (mark.type.name === 'insertion' || mark.type.name === 'deletion') &&
        typeof mark.attrs.revisionId === 'number'
      ) {
        handleAcceptChangeById(mark.attrs.revisionId);
        return;
      }
    }
  }

  function handleReviewRejectAtCursor() {
    const view = opts.getActiveView?.() ?? opts.editorView.value;
    if (!view) return;
    const $from = view.state.selection.$from;
    const boundaryMarks = [
      ...(view.state.storedMarks ?? []),
      ...($from.nodeAfter?.marks ?? []),
      ...($from.nodeBefore?.marks ?? []),
      ...$from.marks(),
    ];
    for (const mark of boundaryMarks) {
      if (
        (mark.type.name === 'insertion' || mark.type.name === 'deletion') &&
        typeof mark.attrs.revisionId === 'number'
      ) {
        handleRejectChangeById(mark.attrs.revisionId);
        return;
      }
    }
  }

  // Thread a reply under a tracked change. Mirrors React's
  // onTrackedChangeReply (DocxEditor.tsx): the reply is a child comment
  // keyed by `parentId = revisionId`, NOT an independently anchored
  // comment. No comment mark is added — the sidebar groups replies by
  // parentId (useCommentSidebarItems) and the card already anchors at the
  // change's own position, so a mark would only pollute the document with
  // a dangling range that has no top-level card.
  function handleTrackedChangeReply(revisionId: number, text: string) {
    const doc = opts.getDocument();
    if (!doc?.package?.document) return;

    const comment = createComment(text, resolveAuthor(), revisionId);
    commitComments([...opts.comments.value, comment]);
    opts.emit('change', doc);
  }

  return {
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
  };
}
