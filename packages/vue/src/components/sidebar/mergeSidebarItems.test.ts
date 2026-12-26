import { describe, test, expect } from 'bun:test';
import type { Comment } from '@xcrong/docx-editor-core/types/content';
import type { TrackedChangeEntry } from '@xcrong/docx-editor-core/utils/comments';
import type { VueSidebarItem } from '../../plugin-api/types';
import { ref } from 'vue';
import {
  useCommentSidebarItems,
  type CommentSidebarItem,
} from '../../composables/useCommentSidebarItems';
import { resolveItemPositions } from './resolveItemPositions';
import {
  mergePluginSidebarItems,
  pluginAnchorKey,
  PLUGIN_ANCHOR_KEY_PREFIX,
} from './mergeSidebarItems';

function comment(id: number): Comment {
  return {
    id,
    author: 'User',
    content: [{ type: 'paragraph', formatting: {}, content: [] }],
  };
}

function change(revisionId: number): TrackedChangeEntry {
  return {
    type: 'insertion',
    text: 'hello',
    author: 'sara.k',
    from: 10,
    to: 15,
    revisionId,
  };
}

function pluginItem(overrides: Partial<VueSidebarItem> = {}): VueSidebarItem {
  return {
    id: 'plugin-a',
    anchorPos: 42,
    render: () => null,
    ...overrides,
  };
}

// Named with a `use` prefix so the repo's react-hooks lint rule treats it as
// a hook wrapper (it only drives the Vue composable to build fixture items).
function useCommentRailFixture(): CommentSidebarItem[] {
  return useCommentSidebarItems({
    comments: ref<Comment[]>([comment(1)]),
    trackedChanges: ref<TrackedChangeEntry[]>([change(100)]),
  }).value;
}

describe('mergePluginSidebarItems — plugin items join the rail list', () => {
  test('plugin items are appended after the comment/tracked-change items', () => {
    const merged = mergePluginSidebarItems(useCommentRailFixture(), [pluginItem()]);
    expect(merged.map((item) => item.id)).toEqual(['comment-1', 'tc-100-0', 'plugin-a']);
    expect(merged.map((item) => item.kind)).toEqual(['comment', 'tracked-change', 'plugin']);
  });

  test('a plugin item keeps its anchoring + sizing fields', () => {
    const merged = mergePluginSidebarItems(
      [],
      [
        pluginItem({
          anchorPos: 77,
          anchorKey: 'comment-9',
          priority: -5,
          fixedY: 320,
          estimatedHeight: 64,
          isTemporary: true,
        }),
      ]
    );
    expect(merged).toHaveLength(1);
    const item = merged[0];
    expect(item.id).toBe('plugin-a');
    expect(item.anchorPos).toBe(77);
    expect(item.anchorKey).toBe('comment-9');
    expect(item.priority).toBe(-5);
    expect(item.fixedY).toBe(320);
    expect(item.estimatedHeight).toBe(64);
    expect(item.isTemporary).toBe(true);
    expect(item.kind === 'plugin' && item.plugin.id).toBe('plugin-a');
  });

  test('a plugin item without an anchorKey gets a synthetic one', () => {
    const merged = mergePluginSidebarItems([], [pluginItem({ id: 'tag-1' })]);
    expect(merged[0].anchorKey).toBe(`${PLUGIN_ANCHOR_KEY_PREFIX}tag-1`);
    expect(pluginAnchorKey(pluginItem({ id: 'tag-1' }))).toBe(`${PLUGIN_ANCHOR_KEY_PREFIX}tag-1`);
    // ...but an explicit anchorKey always wins, so plugins can re-use a
    // layout-engine anchor key.
    expect(pluginAnchorKey(pluginItem({ anchorKey: 'revision-7' }))).toBe('revision-7');
  });

  test('built-in cards win an id collision and duplicate plugin ids collapse', () => {
    const merged = mergePluginSidebarItems(useCommentRailFixture(), [
      pluginItem({ id: 'comment-1' }),
      pluginItem({ id: 'plugin-b' }),
      pluginItem({ id: 'plugin-b', anchorPos: 999 }),
    ]);
    expect(merged.map((item) => item.id)).toEqual(['comment-1', 'tc-100-0', 'plugin-b']);
    const builtIn = merged.find((item) => item.id === 'comment-1');
    expect(builtIn!.kind).toBe('comment');
    // first plugin entry wins, not the later duplicate
    const pluginB = merged.find((item) => item.id === 'plugin-b');
    expect(pluginB!.anchorPos).toBe(42);
  });

  test('no plugin items leaves the comment items untouched', () => {
    const base = useCommentRailFixture();
    for (const plugins of [undefined, null, []]) {
      const merged = mergePluginSidebarItems(base, plugins);
      expect(merged).toEqual(base);
    }
    expect(mergePluginSidebarItems([], [pluginItem()])).toHaveLength(1);
  });
});

describe('plugin items resolve through the shared collision pass', () => {
  test('a plugin item colliding with a comment card is pushed below it', () => {
    const merged = mergePluginSidebarItems(useCommentRailFixture(), [
      pluginItem({ anchorPos: 42 }),
    ]);
    // Both the comment and the plugin anchor at Y=100.
    const anchorPositions = new Map<string, number>([
      ['comment-1', 100],
      ['revision-100', 100],
      [`${PLUGIN_ANCHOR_KEY_PREFIX}plugin-a`, 100],
    ]);
    const positions = new Map(
      resolveItemPositions(merged, anchorPositions, null, 1, new Map(), new Map()).map((p) => [
        p.item.id,
        p.y,
      ])
    );
    const commentY = positions.get('comment-1')!;
    const pluginY = positions.get('plugin-a')!;
    expect(commentY).toBe(100);
    // Comment item wins the slot (priority 0 < plugin default 0 + stable
    // sort order = earlier item), plugin stacks below.
    expect(pluginY).toBeGreaterThan(commentY);
  });

  test('a plugin item anchors by its synthetic key when the layout engine knows it', () => {
    const merged = mergePluginSidebarItems([], [pluginItem({ id: 'tag-2', anchorPos: 5 })]);
    const anchorPositions = new Map<string, number>([[`${PLUGIN_ANCHOR_KEY_PREFIX}tag-2`, 240]]);
    const [resolved] = resolveItemPositions(merged, anchorPositions, null, 1, new Map(), new Map());
    expect(resolved.y).toBe(240);
  });

  test('a plugin item with fixedY skips anchor lookup', () => {
    const merged = mergePluginSidebarItems([], [pluginItem({ fixedY: 50 })]);
    const anchorPositions = new Map<string, number>([[`${PLUGIN_ANCHOR_KEY_PREFIX}plugin-a`, 999]]);
    const [resolved] = resolveItemPositions(merged, anchorPositions, null, 1, new Map(), new Map());
    expect(resolved.y).toBe(50);
  });
});
