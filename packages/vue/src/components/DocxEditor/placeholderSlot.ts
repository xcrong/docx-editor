import { defineComponent, type PropType, type VNodeChild } from 'vue';
import type { DocxEditorProps } from './types';

/**
 * Value accepted by `<DocxEditor :placeholder>` — either a render function
 * (the convention `renderLogo` / `toolbarExtra` use) or a plain `VNodeChild`
 * such as the result of an `h()` call.
 */
export type PlaceholderContent = NonNullable<DocxEditorProps['placeholder']>;

/** Resolve a render function into its content; plain content passes through. */
export function resolvePlaceholder(content: PlaceholderContent): VNodeChild {
  return typeof content === 'function' ? content() : content;
}

/**
 * Renders the `placeholder` prop. A template cannot render a VNode value
 * directly, so resolution happens in a render function.
 */
export const PlaceholderSlot = defineComponent({
  name: 'DocxEditorPlaceholder',
  props: {
    content: {
      type: null as unknown as PropType<PlaceholderContent>,
      required: true,
    },
  },
  setup(props) {
    return () => resolvePlaceholder(props.content);
  },
});
