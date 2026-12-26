import { describe, test, expect, mock } from 'bun:test';
import type { RenderedDomContext } from '@xcrong/docx-editor-core/plugin-api';
import { notifyRenderedDomContextReady } from './renderedDomContextReady';

/**
 * Mirrors React's `onPainted` guard in `useLayoutPipeline`: fire only when the
 * host supplied a callback AND the pages container is mounted.
 */
describe('notifyRenderedDomContextReady', () => {
  const fakeCreate = mock(
    (pagesContainer: HTMLElement, zoom: number) =>
      ({ pagesContainer, zoom }) as unknown as RenderedDomContext
  );

  test('no listener: builds nothing and returns null', () => {
    fakeCreate.mockClear();
    const container = {} as HTMLElement;
    expect(notifyRenderedDomContextReady(undefined, container, 1, fakeCreate)).toBeNull();
    expect(fakeCreate).not.toHaveBeenCalled();
  });

  test('no painted container: builds nothing and returns null', () => {
    fakeCreate.mockClear();
    const callback = mock((_ctx: RenderedDomContext) => {});
    expect(notifyRenderedDomContextReady(callback, null, 1, fakeCreate)).toBeNull();
    expect(fakeCreate).not.toHaveBeenCalled();
    expect(callback).not.toHaveBeenCalled();
  });

  test('listener + container: creates with the container and zoom, then notifies', () => {
    fakeCreate.mockClear();
    const container = {} as HTMLElement;
    const callback = mock((_ctx: RenderedDomContext) => {});
    const context = notifyRenderedDomContextReady(callback, container, 1.5, fakeCreate);

    expect(fakeCreate).toHaveBeenCalledWith(container, 1.5);
    expect(context).not.toBeNull();
    expect(callback).toHaveBeenCalledWith(context);
  });

  test('fires per paint pass with a fresh context (React semantics)', () => {
    fakeCreate.mockClear();
    const container = {} as HTMLElement;
    const seen: RenderedDomContext[] = [];
    const callback = (ctx: RenderedDomContext) => seen.push(ctx);

    notifyRenderedDomContextReady(callback, container, 1, fakeCreate);
    notifyRenderedDomContextReady(callback, container, 1, fakeCreate);

    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
  });
});
