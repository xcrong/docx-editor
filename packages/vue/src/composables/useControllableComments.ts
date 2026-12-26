import { computed, shallowRef, type ComputedRef, type WritableComputedRef } from 'vue';
import type { Comment } from '@xcrong/docx-editor-core/types/content';

/**
 * The comment array — controlled or uncontrolled — exposed as a writable ref so
 * the comment composables keep reading and writing `.value` directly.
 *
 * - Controlled (`controlled()` returns an array, i.e. the host passed
 *   `comments`): the prop is the source of truth for thread metadata (text,
 *   author, replies, resolved status). Writes never touch internal state; they
 *   only report the next array through `onChange` and the host decides whether
 *   to honor it.
 * - Uncontrolled (`controlled()` returns `undefined`): the editor owns the
 *   array; writes update internal state and still report through `onChange`.
 *
 * The document→editor extraction (`extractCommentsAndChanges`, which re-reads
 * `package.document.comments` on every PM transaction) must NOT go through the
 * setter: it would overwrite a controlled prop and spam `onCommentsChange` in
 * both modes. Use `syncComments` for that path — it seeds internal state only.
 *
 * Mirrors the React adapter's controlled routing in `useCommentManagement`
 * (`isControlledComments` + the unified `setComments`).
 */
export interface UseControllableCommentsReturn {
  /** Read/write source for comment thread metadata (sidebar, cards, markers). */
  comments: WritableComputedRef<Comment[]>;
  /** True when the host owns the array through the `comments` prop. */
  isControlled: ComputedRef<boolean>;
  /** Seed the internal array off a loaded document. Silent no-op when controlled. */
  syncComments: (next: Comment[]) => void;
}

export function useControllableComments(
  controlled: () => Comment[] | undefined,
  onChange?: (comments: Comment[]) => void
): UseControllableCommentsReturn {
  // shallowRef: the payload is Document-shaped and always reassigned wholesale.
  const internal = shallowRef<Comment[]>([]);
  const isControlled = computed(() => controlled() !== undefined);

  const comments = computed<Comment[]>({
    get() {
      return controlled() ?? internal.value;
    },
    set(next) {
      const prop = controlled();
      const current = prop ?? internal.value;
      if (next === current) return;
      if (prop === undefined) internal.value = next;
      onChange?.(next);
    },
  });

  function syncComments(next: Comment[]) {
    if (controlled() === undefined) internal.value = next;
  }

  return { comments, isControlled, syncComments };
}
