import { describe, test, expect, mock } from 'bun:test';
import { ref } from 'vue';
import type { Comment } from '@xcrong/docx-editor-core/types/content';
import { useControllableComments } from './useControllableComments';

/**
 * Parity with the React adapter's controlled-comments routing in
 * `useCommentManagement` (`isControlledComments` + the unified `setComments`).
 * The controlled source is a `ref` so the writable `computed` tracks it the way
 * it tracks a reactive `props.comments` in the SFC.
 */
function comment(id: number, extra: Partial<Comment> = {}): Comment {
  return {
    id,
    author: 'User',
    content: [{ type: 'paragraph', formatting: {}, content: [] }],
    ...extra,
  };
}

describe('useControllableComments', () => {
  test('uncontrolled: owns state, updates on write, and reports through onChange', () => {
    const onChange = mock((_list: Comment[]) => {});
    const prop = ref<Comment[] | undefined>(undefined);
    const { comments, isControlled } = useControllableComments(() => prop.value, onChange);

    expect(isControlled.value).toBe(false);
    expect(comments.value).toEqual([]);

    const next = [comment(1)];
    comments.value = next;
    expect(comments.value).toBe(next);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(next);
  });

  test('uncontrolled: syncComments seeds internal state without notifying', () => {
    const onChange = mock((_list: Comment[]) => {});
    const prop = ref<Comment[] | undefined>(undefined);
    const { comments, syncComments } = useControllableComments(() => prop.value, onChange);

    const seeded = [comment(7)];
    syncComments(seeded);
    expect(comments.value).toBe(seeded);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('controlled: prop is the source of truth; writes emit but do not change the value', () => {
    const onChange = mock((_list: Comment[]) => {});
    const prop = ref<Comment[] | undefined>([comment(1)]);
    const { comments, isControlled } = useControllableComments(() => prop.value, onChange);

    expect(isControlled.value).toBe(true);
    expect(comments.value.map((c) => c.id)).toEqual([1]);

    const next = [comment(1), comment(2, { parentId: 1 })];
    comments.value = next;
    // The mutation is reported, but the rendered threads still come from the prop.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(next);
    expect(comments.value.map((c) => c.id)).toEqual([1]);

    // Consumer honors the change by updating the prop.
    prop.value = next;
    expect(comments.value.map((c) => c.id)).toEqual([1, 2]);
  });

  test('controlled: syncComments must not overwrite the prop', () => {
    const onChange = mock((_list: Comment[]) => {});
    const prop = ref<Comment[] | undefined>([comment(1, { done: true })]);
    const { comments, syncComments } = useControllableComments(() => prop.value, onChange);

    // A re-extract from the document model (which holds stale metadata) is ignored.
    syncComments([]);
    expect(comments.value.map((c) => c.id)).toEqual([1]);
    expect(comments.value[0].done).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  test('does not fire onChange when the array identity would not change', () => {
    const onChange = mock((_list: Comment[]) => {});
    const prop = ref<Comment[] | undefined>(undefined);
    const { comments } = useControllableComments(() => prop.value, onChange);

    comments.value = comments.value;
    expect(onChange).not.toHaveBeenCalled();
  });

  test('an empty controlled array is still controlled', () => {
    const onChange = mock((_list: Comment[]) => {});
    const prop = ref<Comment[] | undefined>([]);
    const { comments, isControlled, syncComments } = useControllableComments(
      () => prop.value,
      onChange
    );

    expect(isControlled.value).toBe(true);
    syncComments([comment(3)]);
    expect(comments.value).toEqual([]);
  });

  test('handing the array to the host switches the read source to the prop', () => {
    const prop = ref<Comment[] | undefined>(undefined);
    const { comments, isControlled, syncComments } = useControllableComments(
      () => prop.value,
      undefined
    );

    syncComments([comment(1)]);
    expect(comments.value.map((c) => c.id)).toEqual([1]);

    // Host starts controlling the array.
    prop.value = [comment(2)];
    expect(isControlled.value).toBe(true);
    expect(comments.value.map((c) => c.id)).toEqual([2]);
  });
});
