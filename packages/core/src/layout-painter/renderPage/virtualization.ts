/**
 * Multi-page rendering with virtualization.
 *
 * For documents under VIRTUALIZATION_THRESHOLD pages, all pages render
 * eagerly. Larger documents render only pages near the viewport — off-screen
 * pages are lightweight shells (correct dimensions, no fragment content) so
 * scroll position is preserved. An IntersectionObserver populates and clears
 * page content as the user scrolls. Incremental updates (re-rendering only
 * fingerprint-changed pages) avoid blink when the document model shifts.
 */

import type { FlowBlock, Page, ParagraphBlock, Run, TableBlock } from '../../layout-engine/types';
import type { RevisionInfo } from '../../types/content/trackedChange';
import type { BlockLookup } from '../index';
import {
  PAGE_CLASS_NAMES,
  renderPage,
  applyPageStyles,
  type RenderContext,
  type RenderPageOptions,
} from '../renderPage';
import type { FootnoteRenderItem } from './footnotes';
import { renderEndnotesSection } from './endnotes';
import { pageGeometryFromPage } from '../anchoredObjectPosition';

type FullPageOptions = RenderPageOptions & {
  footnotesByPage?: Map<number, FootnoteRenderItem[]>;
  /**
   * Document-end endnotes (#89). Rendered as a trailing sheet after the
   * last page — not per page — so this rides alongside (not inside)
   * `footnotesByPage`. `endnoteIds` carries the parallel note ids for the
   * `data-endnote-id` navigation hooks. `endnoteRefPmPos` carries the
   * first-reference PM position per id for backref clicks (works even
   * when the reference page is a virtualization shell).
   */
  endnotesSection?: FootnoteRenderItem[];
  endnoteIds?: number[];
  endnoteRefPmPos?: Map<number, number>;
};

/**
 * Build a RenderContext and resolved page options (with footnotes) for a page.
 * Centralises logic shared by populatePageShell, repopulatePageContent, and the eager render path.
 */
function buildPageRenderArgs(
  page: Page,
  totalPages: number,
  options: FullPageOptions
): { context: RenderContext; pageOptions: RenderPageOptions } {
  const context: RenderContext = {
    pageNumber: page.number,
    totalPages,
    section: 'body',
    resolvedCommentIds: options.resolvedCommentIds,
  };
  const pageOptions: RenderPageOptions = { ...options };
  // Per-page header/footer selection when titlePg is enabled
  if (options.titlePg && page.number === 1) {
    pageOptions.headerContent = options.firstPageHeaderContent;
    pageOptions.footerContent = options.firstPageFooterContent;
  }
  if (options.footnotesByPage) {
    const fns = options.footnotesByPage.get(page.number);
    if (fns && fns.length > 0) {
      (pageOptions as RenderPageOptions & { footnoteArea?: FootnoteRenderItem[] }).footnoteArea =
        fns;
    }
  }
  return { context, pageOptions };
}

interface PageShellState {
  element: HTMLElement;
  fingerprint: string;
}

interface PageContainerState {
  pageStates: PageShellState[];
  totalPages: number;
  optionsHash: string;
  pageDataMap: Map<HTMLElement, { page: Page; index: number; rendered: boolean }>;
  currentOptions: FullPageOptions;
}

interface PageContainer extends HTMLElement {
  __pageObserver?: IntersectionObserver;
  __pageRenderState?: PageContainerState;
}

/**
 * Tracked-revision state a block paints but that never changes measured
 * geometry: pilcrow glyphs, margin change bars, colored list markers, struck /
 * recolored runs. A `Page` carries only fragment geometry, so toggling any of
 * this (`pPrDel` accept/reject, suggesting-mode Backspace at a paragraph start)
 * leaves the page's shape identical.
 *
 * `computePageFingerprint` folds the signature per fragment so the incremental
 * paint path repaints exactly the page whose revision cues changed. Without it
 * those pages hashed identically to their pre-toggle state and kept the stale
 * DOM — the deleted-paragraph marker never showed up until something else moved.
 */
export function revisionPaintSignature(block: FlowBlock): string {
  switch (block.kind) {
    case 'paragraph':
      return paragraphRevisionSignature(block as ParagraphBlock);
    case 'table':
      return tableRevisionSignature(block as TableBlock);
    default:
      return '';
  }
}

function paragraphRevisionSignature(block: ParagraphBlock): string {
  const parts: string[] = [];
  const attrs = block.attrs;
  if (attrs) {
    const marks: Array<[string, RevisionInfo | null | undefined]> = [
      ['pins', attrs.pPrIns],
      ['pdel', attrs.pPrDel],
      ['pmfrom', attrs.pPrMoveFrom],
      ['pmto', attrs.pPrMoveTo],
    ];
    for (const [tag, info] of marks) {
      if (info) parts.push(`${tag}:${info.revisionId}:${info.author}`);
    }
    // Property-change histories paint a margin bar + the first entry's triple.
    if (attrs.pPrChange?.length) parts.push(`pchg:${attrs.pPrChange[0]?.info?.id ?? ''}`);
    if (attrs.paraRPrChange?.length) parts.push(`mchg:${attrs.paraRPrChange[0]?.info?.id ?? ''}`);
    if (attrs.sectPrChange?.info) parts.push(`schg:${attrs.sectPrChange.info.id}`);
    // Derived from the paragraph-mark revisions above, but the painter reads the
    // flag (not the source attrs), so it belongs in the digest too.
    if (attrs.listMarkerRevision) parts.push(`lm:${attrs.listMarkerRevision}`);
  }
  const runParts: string[] = [];
  for (let i = 0; i < block.runs.length; i++) {
    const run = block.runs[i] as Run & {
      isInsertion?: boolean;
      isDeletion?: boolean;
      changeAuthor?: string;
      changeRevisionId?: number;
      revisionChange?: { revisionId: number };
    };
    const flags = `${run.isInsertion ? 'i' : ''}${run.isDeletion ? 'd' : ''}`;
    const rpc = run.revisionChange ? `r${run.revisionChange.revisionId}` : '';
    if (!flags && !rpc) continue;
    runParts.push(`${i}${flags}${rpc}${run.changeRevisionId ?? ''}${run.changeAuthor ?? ''}`);
  }
  if (runParts.length) parts.push(`runs:${runParts.join('/')}`);
  return parts.join(';');
}

function tableRevisionSignature(block: TableBlock): string {
  const parts: string[] = [];
  if (block.tblPrChange?.length) parts.push(`tp:${block.tblPrChange[0]?.info?.id ?? ''}`);
  if (block.tblGridChange) parts.push(`tg:${block.tblGridChange.revisionId}`);
  const rowParts: string[] = [];
  for (let ri = 0; ri < block.rows.length; ri++) {
    const row = block.rows[ri];
    const facts: string[] = [];
    if (row.trackedIns) facts.push(`tins:${row.trackedIns.revisionId}`);
    if (row.trackedDel) facts.push(`tdel:${row.trackedDel.revisionId}`);
    if (row.trPrChange?.length) facts.push(`trc:${row.trPrChange[0]?.info?.id ?? ''}`);
    if (row.tblPrExChange?.length) facts.push(`trex:${row.tblPrExChange[0]?.info?.id ?? ''}`);
    for (let ci = 0; ci < row.cells.length; ci++) {
      const cell = row.cells[ci];
      const cellFacts: string[] = [];
      if (cell.trackedMarker) {
        cellFacts.push(`cm:${cell.trackedMarker.kind}:${cell.trackedMarker.info.revisionId}`);
      }
      if (cell.tcPrChange?.length) cellFacts.push(`tc:${cell.tcPrChange[0]?.info?.id ?? ''}`);
      for (const inner of cell.blocks) {
        const sig = revisionPaintSignature(inner);
        if (sig) cellFacts.push(sig);
      }
      if (cellFacts.length) facts.push(`c${ci}[${cellFacts.join(',')}]`);
    }
    if (facts.length) rowParts.push(`r${ri}[${facts.join(',')}]`);
  }
  if (rowParts.length) parts.push(rowParts.join(''));
  return parts.join(';');
}

/**
 * Compute a fingerprint string for a page that changes when its content changes.
 * Used to detect which pages need re-rendering on incremental updates.
 */
function computePageFingerprint(page: Page, blockLookup?: BlockLookup): string {
  const parts: string[] = [];

  // Page-level properties
  parts.push(`s:${page.size.w},${page.size.h}`);
  parts.push(
    `m:${page.margins.top},${page.margins.right},${page.margins.bottom},${page.margins.left}`
  );
  parts.push(`n:${page.number}`);
  if (page.footnoteReservedHeight) parts.push(`fn:${page.footnoteReservedHeight}`);

  // Each fragment's stable properties
  for (const frag of page.fragments) {
    let fp = `${frag.kind}:${frag.blockId},${frag.x},${frag.y},${frag.width},${frag.height}`;
    if (frag.pmStart !== undefined) fp += `,ps:${frag.pmStart}`;
    if (frag.pmEnd !== undefined) fp += `,pe:${frag.pmEnd}`;

    if (frag.kind === 'paragraph') {
      fp += `,fl:${frag.fromLine},tl:${frag.toLine}`;
    } else if (frag.kind === 'table') {
      fp += `,fr:${frag.fromRow},tr:${frag.toRow}`;
    }

    // Revision cues are painted per fragment from the block, never from the
    // measured geometry — pull them from the lookup so a marker toggle whose
    // layout is unchanged still repaints its page.
    const block = blockLookup?.get(String(frag.blockId))?.block;
    if (block) {
      const rev = revisionPaintSignature(block);
      if (rev) fp += `,rv:${rev}`;
    }

    parts.push(fp);
  }

  return parts.join('|');
}

/**
 * Compute a hash for render options that affect all pages globally.
 * When this changes, all pages need a full re-render.
 */
function computeOptionsHash(options: RenderPageOptions): string {
  const parts: string[] = [];

  // Header/footer content changes affect all pages
  if (options.headerContent) {
    parts.push(
      `hdr:${options.headerContent.blocks.length},${options.headerContent.height},${
        options.headerContent.visualTop ?? 0
      },${options.headerContent.visualBottom ?? options.headerContent.height}`
    );
  }
  if (options.footerContent) {
    parts.push(
      `ftr:${options.footerContent.blocks.length},${options.footerContent.height},${
        options.footerContent.visualTop ?? 0
      },${options.footerContent.visualBottom ?? options.footerContent.height}`
    );
  }
  if (options.firstPageHeaderContent) {
    parts.push(
      `fp-hdr:${options.firstPageHeaderContent.blocks.length},${options.firstPageHeaderContent.height}`
    );
  }
  if (options.firstPageFooterContent) {
    parts.push(
      `fp-ftr:${options.firstPageFooterContent.blocks.length},${options.firstPageFooterContent.height}`
    );
  }
  if (options.titlePg) parts.push('titlePg');

  // Theme changes
  if (options.theme) {
    parts.push(`thm:${options.theme.name ?? 'default'}`);
  }

  // Page border changes
  if (options.pageBorders) {
    parts.push(`pb:${JSON.stringify(options.pageBorders)}`);
  }

  // Header/footer distances
  if (options.headerDistance !== undefined) parts.push(`hd:${options.headerDistance}`);
  if (options.footerDistance !== undefined) parts.push(`fd:${options.footerDistance}`);

  // Document-end endnotes (#89): any change rebuilds fully (the incremental
  // path only re-syncs identical content to the container end).
  const fullOpts = options as FullPageOptions;
  if (fullOpts.endnotesSection && fullOpts.endnotesSection.length > 0) {
    const ids = (fullOpts.endnoteIds ?? []).join(',');
    const textLen = fullOpts.endnotesSection.reduce((n, fn) => n + fn.text.length, 0);
    parts.push(`en:${ids}#${fullOpts.endnotesSection.length}+${textLen}`);
  }

  return parts.join('|');
}

/**
 * Apply standard container styles for the pages wrapper.
 */
function applyContainerStyles(container: HTMLElement, pageGap: number): void {
  container.style.display = 'flex';
  container.style.flexDirection = 'column';
  container.style.alignItems = 'center';
  container.style.gap = `${pageGap}px`;
  container.style.padding = `${pageGap}px`;
  container.style.backgroundColor = 'var(--doc-bg, #f8f9fa)';
}

/** Pages to keep rendered above and below the visible area for smooth scrolling. */
const VIRTUALIZATION_BUFFER = 2;

/** Minimum page count before virtualization kicks in. */
const VIRTUALIZATION_THRESHOLD = 8;

export type RenderPagesUpdateKind = 'incremental' | 'full';

/**
 * Render multiple pages to a container with virtualization for large documents.
 *
 * For documents with fewer than VIRTUALIZATION_THRESHOLD pages, all pages
 * are rendered eagerly. For larger documents, only pages near the visible
 * viewport are fully rendered — off-screen pages are lightweight shells
 * with correct dimensions to preserve scroll position.
 *
 * An IntersectionObserver watches page elements and populates/clears
 * content as pages scroll into and out of view.
 */
/**
 * Sync the trailing document-end endnote sheet (#89) to the container end.
 *
 * The sheet is NOT a `.layout-page` (page count, scroll-to-page, and
 * virtualization shells must not see it) and its content is NOT inside
 * `.layout-page-content` (body-scoped PM queries must not match note runs).
 * Idempotent: removes the stale sheet when there is nothing to show, else
 * (re)renders fresh and appends last — so the incremental path, which
 * appends grown pages via `appendChild`, can call this afterwards to keep
 * the sheet trailing.
 */
function syncEndnotesSection(
  container: HTMLElement,
  pages: Page[],
  totalPages: number,
  options: FullPageOptions
): void {
  const existing = container.querySelector(':scope > .layout-endnotes-section');
  const items = options.endnotesSection;
  if (!items || items.length === 0 || pages.length === 0) {
    existing?.remove();
    return;
  }
  const lastPage = pages[pages.length - 1];
  const geometry = pageGeometryFromPage(lastPage);
  const context: RenderContext = {
    pageNumber: totalPages + 1,
    totalPages: totalPages + 1,
    section: 'body',
    resolvedCommentIds: options.resolvedCommentIds,
  };
  const doc = options.document ?? document;
  const fresh = renderEndnotesSection(items, options.endnoteIds ?? [], context, doc, {
    contentWidth: geometry.contentWidth,
    pageWidth: lastPage.size.w,
    refPmPos: options.endnoteRefPmPos,
  });
  if (existing) {
    existing.replaceWith(fresh);
  } else {
    container.appendChild(fresh);
  }
}

export function renderPages(
  pages: Page[],
  container: HTMLElement,
  options: RenderPageOptions & {
    pageGap?: number;
    footnotesByPage?: Map<number, FootnoteRenderItem[]>;
    endnotesSection?: FootnoteRenderItem[];
    endnoteIds?: number[];
    endnoteRefPmPos?: Map<number, number>;
  } = {}
): RenderPagesUpdateKind {
  const totalPages = pages.length;
  const pageGap = options.pageGap ?? 24;
  const pc = container as PageContainer;
  const prevState = pc.__pageRenderState;
  const currentOptionsHash = computeOptionsHash(options);
  const useVirtualization = totalPages >= VIRTUALIZATION_THRESHOLD;

  // Determine if we can do an incremental update
  const canIncremental =
    prevState && prevState.optionsHash === currentOptionsHash && useVirtualization;

  if (canIncremental) {
    // --- INCREMENTAL UPDATE PATH ---
    const prevShells = prevState.pageStates;
    const prevDataMap = prevState.pageDataMap;
    const observer = pc.__pageObserver;

    // Compute new fingerprints
    const newFingerprints: string[] = [];
    for (const page of pages) {
      newFingerprints.push(computePageFingerprint(page, options.blockLookup));
    }

    // If total page count changed, NUMPAGES fields in headers/footers are stale.
    // Force re-render of all currently-rendered pages.
    const totalPagesChanged = prevState.totalPages !== totalPages;

    // Update existing pages
    const commonCount = Math.min(prevShells.length, pages.length);
    for (let i = 0; i < commonCount; i++) {
      const prev = prevShells[i];
      const newFp = newFingerprints[i];

      if (prev.fingerprint === newFp && !totalPagesChanged) {
        // Page unchanged — update data map with new page data (references may differ)
        const data = prevDataMap.get(prev.element);
        if (data) {
          data.page = pages[i];
        }
        continue;
      }

      // Page changed — update the shell
      const shell = prev.element;
      const data = prevDataMap.get(shell);

      // Update data map entry
      if (data) {
        data.page = pages[i];

        if (data.rendered) {
          // Surgically replace only the content area, preserving header/footer.
          // When the page count changes, PAGE/NUMPAGES fields in HF are stale,
          // so refresh the header/footer DOM as well.
          repopulatePageContent(shell, prevDataMap, totalPages, options, totalPagesChanged);
        }
        // If not rendered, it will be populated when it scrolls into view
      }

      // Update fingerprint
      prev.fingerprint = newFp;

      // Update page styles in case size changed
      applyPageStyles(shell, pages[i].size.w, pages[i].size.h, options);
      shell.dataset.pageNumber = String(pages[i].number);
    }

    // Handle new pages (document grew)
    if (pages.length > prevShells.length) {
      const doc = options.document ?? document;
      for (let i = prevShells.length; i < pages.length; i++) {
        const page = pages[i];
        const pageEl = doc.createElement('div');
        pageEl.className = options.pageClassName ?? PAGE_CLASS_NAMES.page;
        pageEl.dataset.pageNumber = String(page.number);
        pageEl.dataset.pageIndex = String(i);
        applyPageStyles(pageEl, page.size.w, page.size.h, options);
        container.appendChild(pageEl);

        prevShells.push({ element: pageEl, fingerprint: newFingerprints[i] });
        prevDataMap.set(pageEl, { page, index: i, rendered: false });

        if (observer) {
          observer.observe(pageEl);
        }
      }
    }

    // Handle removed pages (document shrank)
    if (pages.length < prevShells.length) {
      for (let i = prevShells.length - 1; i >= pages.length; i--) {
        const shell = prevShells[i].element;
        if (observer) {
          observer.unobserve(shell);
        }
        prevDataMap.delete(shell);
        container.removeChild(shell);
      }
      prevShells.length = pages.length;
    }

    // Update indices in data map (they may have shifted)
    for (let i = 0; i < prevShells.length; i++) {
      const data = prevDataMap.get(prevShells[i].element);
      if (data) {
        data.index = i;
      }
    }

    // Update stored state with fresh options (blockLookup, footnotes, etc.)
    prevState.totalPages = totalPages;
    prevState.currentOptions = options;

    // Grown pages appended above land after the endnote sheet; re-sync it
    // trailing (content is unchanged here — the options hash covers that).
    syncEndnotesSection(container, pages, totalPages, options);

    return 'incremental';
  }

  // --- FULL REBUILD PATH ---

  // Disconnect any previous observer
  const prevObserver = pc.__pageObserver;
  if (prevObserver) {
    prevObserver.disconnect();
    pc.__pageObserver = undefined;
  }

  // Clear existing content
  container.innerHTML = '';
  pc.__pageRenderState = undefined;

  applyContainerStyles(container, pageGap);

  // Build all page shells
  const pageShells: HTMLElement[] = [];
  const fingerprints: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    fingerprints.push(computePageFingerprint(page, options.blockLookup));

    if (!useVirtualization) {
      // Small document: render all pages eagerly
      const { context, pageOptions } = buildPageRenderArgs(page, totalPages, options);
      const pageEl = renderPage(page, context, pageOptions);
      container.appendChild(pageEl);
      pageShells.push(pageEl);
    } else {
      // Large document: create lightweight shell with correct dimensions
      const doc = options.document ?? document;
      const pageEl = doc.createElement('div');
      pageEl.className = options.pageClassName ?? PAGE_CLASS_NAMES.page;
      pageEl.dataset.pageNumber = String(page.number);
      pageEl.dataset.pageIndex = String(i);
      applyPageStyles(pageEl, page.size.w, page.size.h, options);
      container.appendChild(pageEl);
      pageShells.push(pageEl);
    }
  }

  if (!useVirtualization) {
    // Store state for potential future incremental updates (won't be used
    // since small docs skip the incremental path, but keeps data consistent)
    syncEndnotesSection(container, pages, totalPages, options);
    return 'full';
  }

  // --- Virtualization via IntersectionObserver ---

  // Store page data for lazy rendering
  const pageDataMap = new Map<HTMLElement, { page: Page; index: number; rendered: boolean }>();
  for (let i = 0; i < pages.length; i++) {
    pageDataMap.set(pageShells[i], { page: pages[i], index: i, rendered: false });
  }

  // Use the browser viewport as intersection root.
  // The observer reads from pc.__pageRenderState so it always uses
  // the latest options/totalPages (updated by the incremental path).
  const observer = new IntersectionObserver(
    (entries) => {
      const renderState = pc.__pageRenderState;
      if (!renderState) return;
      const {
        currentOptions: liveOptions,
        totalPages: liveTotalPages,
        pageDataMap: liveDataMap,
      } = renderState;

      for (const entry of entries) {
        const shell = entry.target as HTMLElement;
        const data = liveDataMap.get(shell);
        if (!data) continue;

        if (entry.isIntersecting) {
          // Page is near viewport — render it and neighbors
          populatePageShell(shell, liveDataMap, liveTotalPages, liveOptions);

          // Also render buffer pages above and below
          for (let offset = -VIRTUALIZATION_BUFFER; offset <= VIRTUALIZATION_BUFFER; offset++) {
            const neighborIdx = data.index + offset;
            if (
              neighborIdx >= 0 &&
              neighborIdx < renderState.pageStates.length &&
              neighborIdx !== data.index
            ) {
              populatePageShell(
                renderState.pageStates[neighborIdx].element,
                liveDataMap,
                liveTotalPages,
                liveOptions
              );
            }
          }
        }
      }

      // Sweep: depopulate pages far from any currently-visible page.
      const viewportHeight = window.innerHeight;
      const nearThreshold = viewportHeight * 3;
      const nearIndices = new Set<number>();

      for (const [el, data] of liveDataMap) {
        if (!data.rendered) continue;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > -nearThreshold && rect.top < viewportHeight + nearThreshold) {
          nearIndices.add(data.index);
        }
      }

      for (const [el, data] of liveDataMap) {
        if (!data.rendered) continue;
        let keepRendered = false;
        for (const nearIdx of nearIndices) {
          if (Math.abs(data.index - nearIdx) <= VIRTUALIZATION_BUFFER + 1) {
            keepRendered = true;
            break;
          }
        }
        if (!keepRendered && nearIndices.size > 0) {
          depopulatePageShell(el, liveDataMap);
        }
      }
    },
    {
      root: null,
      rootMargin: '1500px 0px 1500px 0px',
    }
  );

  // Observe all page shells
  for (const shell of pageShells) {
    observer.observe(shell);
  }

  // Store observer and render state on the container BEFORE eager rendering,
  // so the populatePageShell calls below can find state if needed.
  pc.__pageObserver = observer;
  pc.__pageRenderState = {
    pageStates: pageShells.map((el, i) => ({ element: el, fingerprint: fingerprints[i] })),
    totalPages,
    optionsHash: currentOptionsHash,
    pageDataMap,
    currentOptions: options,
  };

  // Eagerly render the first few pages so the initial view isn't blank
  const initialRenderCount = Math.min(pages.length, VIRTUALIZATION_BUFFER + 3);
  for (let i = 0; i < initialRenderCount; i++) {
    populatePageShell(pageShells[i], pageDataMap, totalPages, options);
  }

  // The endnote sheet is never virtualized (few items, always trailing).
  syncEndnotesSection(container, pages, totalPages, options);

  return 'full';
}

/**
 * Populate a page shell with full rendered content.
 */
function populatePageShell(
  shell: HTMLElement,
  pageDataMap: Map<HTMLElement, { page: Page; index: number; rendered: boolean }>,
  totalPages: number,
  options: FullPageOptions
): void {
  const data = pageDataMap.get(shell);
  if (!data || data.rendered) return;

  const { context, pageOptions } = buildPageRenderArgs(data.page, totalPages, options);
  const fullPageEl = renderPage(data.page, context, pageOptions);

  while (fullPageEl.firstChild) {
    shell.appendChild(fullPageEl.firstChild);
  }

  data.rendered = true;
}

/**
 * Surgically replace only the content area of a rendered page shell.
 * Preserves header/footer elements to avoid blinking, unless
 * `refreshHeaderFooter` is set (e.g. total page count changed, which
 * invalidates PAGE/NUMPAGES fields painted in HF).
 */
function repopulatePageContent(
  shell: HTMLElement,
  pageDataMap: Map<HTMLElement, { page: Page; index: number; rendered: boolean }>,
  totalPages: number,
  options: FullPageOptions,
  refreshHeaderFooter = false
): void {
  const data = pageDataMap.get(shell);
  if (!data) return;

  const { context, pageOptions } = buildPageRenderArgs(data.page, totalPages, options);

  // Render a full page off-screen
  const fullPageEl = renderPage(data.page, context, pageOptions);

  // Extract the new content area from the rendered page
  const newContentEl = fullPageEl.querySelector(`.${PAGE_CLASS_NAMES.content}`);
  const oldContentEl = shell.querySelector(`.${PAGE_CLASS_NAMES.content}`);

  if (newContentEl && oldContentEl) {
    // Replace only the content area — header/footer stay untouched
    shell.replaceChild(newContentEl, oldContentEl);
    if (refreshHeaderFooter) {
      const newHeaderEl = fullPageEl.querySelector(`.${PAGE_CLASS_NAMES.header}`);
      const oldHeaderEl = shell.querySelector(`.${PAGE_CLASS_NAMES.header}`);
      if (newHeaderEl && oldHeaderEl) {
        shell.replaceChild(newHeaderEl, oldHeaderEl);
      }
      const newFooterEl = fullPageEl.querySelector(`.${PAGE_CLASS_NAMES.footer}`);
      const oldFooterEl = shell.querySelector(`.${PAGE_CLASS_NAMES.footer}`);
      if (newFooterEl && oldFooterEl) {
        shell.replaceChild(newFooterEl, oldFooterEl);
      }
    }
  } else {
    // Fallback: full replace if structure doesn't match
    shell.innerHTML = '';
    data.rendered = false;
    populatePageShell(shell, pageDataMap, totalPages, options);
  }
}

/**
 * Clear a page shell's content (keep shell dimensions for scroll).
 */
function depopulatePageShell(
  shell: HTMLElement,
  pageDataMap: Map<HTMLElement, { page: Page; index: number; rendered: boolean }>
): void {
  const data = pageDataMap.get(shell);
  if (!data || !data.rendered) return;

  shell.innerHTML = '';
  data.rendered = false;
}

/**
 * Force every virtualized page shell in `container` to be fully rendered.
 *
 * Virtualization keeps off-screen pages as empty shells so cloning the
 * pages container for print (or any DOM snapshot) yields blank pages past
 * the visible band. Callers that need every page populated — print,
 * export-to-HTML, pdf snapshot — should call this first.
 *
 * No-op for small documents (rendered eagerly) or containers that were
 * never managed by `renderPages`. Returns the number of shells populated
 * by this call (useful for tests).
 */
export function renderAllPagesNow(container: HTMLElement): number {
  const pc = container as PageContainer;
  const state = pc.__pageRenderState;
  if (!state) return 0;

  const { pageStates, totalPages, currentOptions, pageDataMap } = state;
  let populated = 0;
  for (const { element } of pageStates) {
    const data = pageDataMap.get(element);
    if (!data || data.rendered) continue;
    populatePageShell(element, pageDataMap, totalPages, currentOptions);
    populated++;
  }
  return populated;
}
