/**
 * UnifiedSidebar
 *
 * Renders sidebar items from any source (comments, template tags, plugins)
 * in a single column with shared collision avoidance and positioning.
 */

import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type { ReactSidebarItem, RenderedDomContext } from '../plugin-api/types';
import { SIDEBAR_WIDTH, SIDEBAR_PAGE_GAP, SIDEBAR_DOCUMENT_SHIFT } from './sidebar/constants';
import { resolveItemPositions } from './sidebar/resolveItemPositions';
import { computeVisibleSidebarIds, DEFAULT_SIDEBAR_CARD_HEIGHT } from './sidebar/sidebarWindow';
import { useTranslation } from '../i18n';

export { SIDEBAR_WIDTH, SIDEBAR_PAGE_GAP, SIDEBAR_DOCUMENT_SHIFT } from './sidebar/constants';

export interface UnifiedSidebarProps {
  items: ReactSidebarItem[];
  anchorPositions: Map<string, number>;
  renderedDomContext: RenderedDomContext | null;
  pageWidth: number;
  zoom: number;
  editorContainerRef: React.RefObject<HTMLDivElement | null>;
  onExpandedItemChange?: (itemId: string | null) => void;
  /** Controlled: sidebar item to expand based on cursor position. */
  activeItemId?: string | null;
  /**
   * Fires when the user clicks a card (expand toggle) so the parent can
   * also scroll the document to the card's anchor (comment navigation).
   * Fires for both expand and collapse clicks.
   */
  onItemNavigate?: (itemId: string) => void;
}

export function UnifiedSidebar({
  items,
  anchorPositions,
  renderedDomContext,
  pageWidth,
  zoom,
  editorContainerRef,
  onExpandedItemChange,
  activeItemId,
  onItemNavigate,
}: UnifiedSidebarProps) {
  const { t } = useTranslation();
  // Fully controlled: parent owns expansion state via activeItemId
  const expandedItem = activeItemId ?? null;
  // Ref keeps toggleExpand stable so card children don't re-render on every cursor move
  const expandedItemRef = useRef(expandedItem);
  expandedItemRef.current = expandedItem;
  // Same stability treatment for the navigate callback.
  const onItemNavigateRef = useRef(onItemNavigate);
  onItemNavigateRef.current = onItemNavigate;

  const [initialPositionsDone, setInitialPositionsDone] = useState(false);
  const cardHeightsRef = useRef<Map<string, number>>(new Map());
  const lastKnownRef = useRef<Map<string, number>>(new Map());
  const knownCardsRef = useRef<Set<string>>(new Set());
  const sidebarRef = useRef<HTMLDivElement>(null);
  const cardElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  // Stable ref callbacks per item ID — avoids creating new closures on every render
  const measureRefsRef = useRef<Map<string, (el: HTMLDivElement | null) => void>>(new Map());

  const [positionVersion, setPositionVersion] = useState(0);

  // --- Viewport windowing (issue #180) ---
  // Only cards overlapping the scroll viewport (+ overscan) are mounted.
  // Positions still come from the full `resolved` list so collision avoidance
  // is unaffected. `clientHeight <= 0` disables windowing (nothing unmounts).
  const [viewport, setViewport] = useState({ scrollTop: 0, clientHeight: 0 });
  const viewportRef = useRef(viewport);
  const [focusedItemId, setFocusedItemId] = useState<string | null>(null);

  const cardIdForNode = useCallback((node: unknown): string | null => {
    const el = node as HTMLElement | null | undefined;
    if (!el || typeof el.closest !== 'function') return null;
    const card = el.closest('[data-card-id]') as HTMLElement | null;
    return card?.dataset?.cardId ?? null;
  }, []);

  useEffect(() => {
    const container = editorContainerRef?.current;
    if (!container) return;

    let raf = 0;
    const read = () => {
      raf = 0;
      const next = { scrollTop: container.scrollTop, clientHeight: container.clientHeight };
      const prev = viewportRef.current;
      if (prev.scrollTop === next.scrollTop && prev.clientHeight === next.clientHeight) return;
      viewportRef.current = next;
      setViewport(next);
    };
    const schedule = () => {
      if (raf === 0) raf = requestAnimationFrame(read);
    };

    read();
    container.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    return () => {
      cancelAnimationFrame(raf);
      container.removeEventListener('scroll', schedule);
      observer.disconnect();
    };
  }, [editorContainerRef]);

  const resolved = useMemo(
    () =>
      resolveItemPositions(
        items,
        anchorPositions,
        renderedDomContext,
        zoom,
        cardHeightsRef.current,
        lastKnownRef.current
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, anchorPositions, renderedDomContext, zoom, positionVersion]
  );

  const hasPositions = resolved.length > 0;

  // Build position map for O(1) lookup by item ID
  const positionMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of resolved) {
      map.set(r.item.id, r.y);
    }
    return map;
  }, [resolved]);

  // Track newly positioned cards in an effect (not during render)
  useEffect(() => {
    for (const r of resolved) {
      knownCardsRef.current.add(r.item.id);
    }
  }, [resolved]);

  // Ids to mount: cards overlapping the scroll viewport plus one viewport
  // height of overscan. The expanded card and any card holding focus are
  // always kept so expansion state and keyboard focus survive a scroll.
  const visibleIds = useMemo(() => {
    if (resolved.length === 0) return null;
    const entries = resolved.map((r) => ({
      id: r.item.id,
      y: r.y,
      height:
        cardHeightsRef.current.get(r.item.id) ??
        r.item.estimatedHeight ??
        DEFAULT_SIDEBAR_CARD_HEIGHT,
    }));
    const keep = new Set<string>();
    if (expandedItem) keep.add(expandedItem);
    if (focusedItemId) keep.add(focusedItemId);
    const activeCardId = cardIdForNode(
      typeof document !== 'undefined' ? document.activeElement : null
    );
    if (activeCardId) keep.add(activeCardId);
    return computeVisibleSidebarIds(entries, {
      scrollTop: viewport.scrollTop,
      clientHeight: viewport.clientHeight,
      overscan: viewport.clientHeight,
      keepIds: keep,
    });
    // `positionVersion` covers card heights (they live in a ref) — the same
    // convention `resolved` above relies on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, viewport, expandedItem, focusedItemId, positionVersion, cardIdForNode]);

  // Cards that have not resolved a position stay mounted: they carry the
  // measure ref that feeds collision avoidance on the next layout pass.
  const renderedItems = useMemo(
    () =>
      visibleIds === null
        ? items
        : items.filter((item) => visibleIds.has(item.id) || !positionMap.has(item.id)),
    [items, visibleIds, positionMap]
  );
  // Identity of the mounted set — effect deps can use it to re-measure and
  // re-observe cards that scrolled into the window.
  const renderedKey = useMemo(
    () => renderedItems.map((item) => item.id).join('\u0000'),
    [renderedItems]
  );

  // Re-measure card heights and bump positionVersion only if anything
  // changed, so the collision-avoidance useMemo re-runs with real sizes.
  // Reads are batched in a single rAF to avoid forced sync layout.
  const remeasureAll = useCallback(() => {
    let changed = false;
    for (const [id, el] of cardElsRef.current) {
      const h = el.offsetHeight;
      if (cardHeightsRef.current.get(id) !== h) {
        cardHeightsRef.current.set(id, h);
        changed = true;
      }
    }
    if (changed) setPositionVersion((v) => v + 1);
  }, []);

  // Items added/removed (incl. programmatic add via agent ref). The ref
  // callback captures heights only on mount, so re-measure once they've
  // committed (rAF) and again after layout settles (400ms).
  useEffect(() => {
    const raf = requestAnimationFrame(remeasureAll);
    const timerFull = setTimeout(() => {
      remeasureAll();
      setInitialPositionsDone(true);
    }, 400);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timerFull);
    };
  }, [items.length, remeasureAll]);

  useEffect(() => {
    const container = editorContainerRef?.current;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => setPositionVersion((v) => v + 1));
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [editorContainerRef]);

  // Re-measure on expand/collapse and whenever the mounted set changes
  // (cards scrolling into the window) so collision avoidance uses real sizes.
  useEffect(() => {
    const raf = requestAnimationFrame(remeasureAll);
    return () => cancelAnimationFrame(raf);
  }, [expandedItem, renderedKey, remeasureAll]);

  // Watch all cards for ongoing size changes (font loads, wrap shifts,
  // typing in a reply input). Previously only the expanded card was
  // observed, so a collapsed card growing after measure (e.g. webfont
  // swap) kept a stale height and overlaps stuck permanently.
  useEffect(() => {
    const els = Array.from(cardElsRef.current.entries());
    if (els.length === 0) return;
    let rafId: number;
    const observer = new ResizeObserver((entries) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          for (const [id, el] of cardElsRef.current) {
            if (el === target) {
              cardHeightsRef.current.set(id, target.offsetHeight);
              break;
            }
          }
        }
        setPositionVersion((v) => v + 1);
      });
    });
    els.forEach(([, el]) => observer.observe(el));
    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [expandedItem, items.length, renderedKey]);

  const getMeasureRef = useCallback((itemId: string): ((el: HTMLDivElement | null) => void) => {
    let fn = measureRefsRef.current.get(itemId);
    if (!fn) {
      fn = (el: HTMLDivElement | null) => {
        if (el) {
          cardElsRef.current.set(itemId, el);
          cardHeightsRef.current.set(itemId, el.offsetHeight);
        } else {
          cardElsRef.current.delete(itemId);
          // Keep the last measured height: a card unmounts because it left the
          // scroll window, and its height must survive so the resolved
          // positions do not shift when it scrolls back in.
        }
      };
      measureRefsRef.current.set(itemId, fn);
    }
    return fn;
  }, []);

  const toggleExpand = useCallback(
    (itemId: string) => {
      onExpandedItemChange?.(expandedItemRef.current === itemId ? null : itemId);
      // Card click also navigates: scroll the document to the anchor.
      // Selection is intentionally untouched — moving the PM cursor here
      // would fight the cursor-driven expansion model.
      onItemNavigateRef.current?.(itemId);
    },
    [onExpandedItemChange]
  );

  if (items.length === 0) return null;

  return (
    <aside
      ref={sidebarRef}
      className="docx-unified-sidebar"
      role="complementary"
      aria-label={t('sidebar.ariaLabel')}
      style={{
        position: 'absolute',
        top: 0,
        left: `calc(50% - ${SIDEBAR_DOCUMENT_SHIFT}px + ${(pageWidth * zoom) / 2 + SIDEBAR_PAGE_GAP}px)`,
        width: SIDEBAR_WIDTH,
        fontFamily: "'Google Sans', Roboto, Arial, sans-serif",
        zIndex: 40,
        backgroundColor: 'transparent',
        overflowY: 'visible',
        overflowX: 'visible',
        opacity: hasPositions ? 1 : 0,
        transition: 'opacity 0.15s ease',
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onFocus={(e) => setFocusedItemId(cardIdForNode(e.target))}
      onBlur={(e) => {
        const id = cardIdForNode(e.target);
        setFocusedItemId((current) => (current === id ? null : current));
      }}
    >
      <div style={{ position: 'relative' }}>
        {renderedItems.map((item) => {
          const yPos = positionMap.get(item.id);
          const isExpanded = expandedItem === item.id;
          const isKnown = knownCardsRef.current.has(item.id);
          const isNewCard = !isKnown && yPos !== undefined;
          const noPosition = hasPositions && !positionMap.has(item.id);

          const style: React.CSSProperties = hasPositions
            ? yPos !== undefined
              ? { position: 'absolute', top: yPos, left: 0, right: 0, opacity: 1 }
              : {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  opacity: 0,
                  visibility: 'hidden',
                }
            : { marginBottom: 6 };

          const transition = noPosition
            ? 'none'
            : isNewCard || item.isTemporary
              ? 'opacity 0.2s ease'
              : initialPositionsDone
                ? 'opacity 0.2s ease, top 0.15s ease'
                : 'none';

          return (
            <div key={item.id} data-card-id={item.id} style={{ ...style, transition }}>
              {item.render({
                isExpanded,
                onToggleExpand: () => toggleExpand(item.id),
                measureRef: getMeasureRef(item.id),
              })}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
