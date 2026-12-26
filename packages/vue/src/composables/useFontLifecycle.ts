import { onBeforeUnmount, watch } from 'vue';
import {
  onFontsLoaded,
  onFontError,
  loadFontDefinitions,
  type FontDefinition,
} from '@xcrong/docx-editor-core/utils';

/**
 * Vue counterpart to React's `useFontLifecycle`. Owns the editor's three font
 * lifecycle wires:
 *
 * 1. Re-registers custom faces from the `fonts` prop on identity change.
 *    The loader dedupes by `family|weight`, so re-runs are cheap.
 * 2. Forward the global `onFontsLoaded` event to the consumer's callback.
 * 3. Forward font-load failures to the supplied error handler. `<DocxEditor>`
 *    passes `(err) => emit('error', err)`; `emit` is stable per `<script setup>`
 *    instance, so the subscription stays on a single listener for the
 *    component's lifetime.
 *
 * The callback prop is read through a getter rather than captured, so both
 * subscriptions mount once for the component's lifetime — an inline
 * `onFontsLoaded={() => …}` in the parent template does not churn core's
 * subscriber Set on every render (React reaches the same result with a ref).
 */
export function useFontLifecycle(
  fontsGetter: () => ReadonlyArray<FontDefinition> | undefined,
  onError: (error: Error) => void,
  onFontsLoadedCallback: () => (() => void) | undefined
): void {
  watch(
    fontsGetter,
    (next) => {
      void loadFontDefinitions(next);
    },
    { immediate: true }
  );

  const unsubscribeError = onFontError(onError);
  const unsubscribeFontsLoaded = onFontsLoaded(() => onFontsLoadedCallback()?.());
  onBeforeUnmount(() => {
    unsubscribeError();
    unsubscribeFontsLoaded();
  });
}
