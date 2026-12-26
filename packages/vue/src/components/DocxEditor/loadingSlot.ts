import { defineComponent, type PropType, type VNodeChild } from 'vue';
import type { DocxEditorProps } from './types';

/**
 * Value accepted by `<DocxEditor :loading-indicator>` — either a render
 * function (the convention `renderLogo` / `toolbarExtra` use) or a plain
 * `VNodeChild` such as the result of an `h()` call.
 */
export type LoadingIndicatorContent = NonNullable<DocxEditorProps['loadingIndicator']>;

/** Resolve a render function into its content; plain content passes through. */
export function resolveLoadingIndicator(content: LoadingIndicatorContent): VNodeChild {
  return typeof content === 'function' ? content() : content;
}

/**
 * Renders the `loadingIndicator` prop. A template cannot render a VNode value
 * directly, so resolution happens in a render function.
 */
export const LoadingIndicatorSlot = defineComponent({
  name: 'DocxEditorLoadingIndicator',
  props: {
    content: {
      type: null as unknown as PropType<LoadingIndicatorContent>,
      required: true,
    },
  },
  setup(props) {
    return () => resolveLoadingIndicator(props.content);
  },
});
