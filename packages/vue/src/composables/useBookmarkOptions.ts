/**
 * Bookmark name list for the Insert > Hyperlink dialog's bookmark picker.
 *
 * Reads the PM doc's `bookmarks` attrs (Word `w:bookmarkStart`, minus the
 * `_`-prefixed internal ones) and returns them sorted by name. Extracted from
 * `DocxEditor.vue` (eslint max-lines); `stateTick` is touched so the list
 * re-derives on every transaction.
 */
import { computed, type ComputedRef, type Ref } from 'vue';
import type { EditorView } from 'prosemirror-view';

export interface BookmarkOption {
  name: string;
  label?: string;
}

export interface UseBookmarkOptionsOptions {
  editorView: Ref<EditorView | null>;
  /** Bumped on every transaction; read so the computed invalidates. */
  stateTick: Ref<number>;
}

export function useBookmarkOptions(opts: UseBookmarkOptionsOptions): ComputedRef<BookmarkOption[]> {
  return computed(() => {
    void opts.stateTick.value;
    const view = opts.editorView.value;
    if (!view) return [];
    const seen = new Set<string>();
    const options: BookmarkOption[] = [];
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
}
