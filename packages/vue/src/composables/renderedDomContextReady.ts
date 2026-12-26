/**
 * Post-paint notification helper for `onRenderedDomContextReady`.
 *
 * Mirrors React's `onPainted` hook in
 * `packages/react/src/components/DocxEditor/hooks/useLayoutPipeline.ts`: the
 * host callback gets a fresh `RenderedDomContext` over the pages container
 * after every paint pass, and nothing is built when the host has no listener
 * or the container is not mounted yet.
 */

import type { RenderedDomContext } from '@xcrong/docx-editor-core/plugin-api';

export type RenderedDomContextFactory = (
  pagesContainer: HTMLElement,
  zoom: number
) => RenderedDomContext;

/**
 * Create the context and hand it to `callback`. Returns null (and skips the
 * factory) when there is no listener or no painted container to measure.
 */
export function notifyRenderedDomContextReady(
  callback: ((context: RenderedDomContext) => void) | undefined,
  pagesContainer: HTMLElement | null,
  zoom: number,
  create: RenderedDomContextFactory
): RenderedDomContext | null {
  if (!callback || !pagesContainer) return null;
  const context = create(pagesContainer, zoom);
  callback(context);
  return context;
}
