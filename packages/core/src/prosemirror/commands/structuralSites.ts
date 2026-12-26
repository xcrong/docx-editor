/**
 * Structural-revision site finders for accept/reject-by-id.
 *
 * Pure document walks shared by `resolveById` in `./comments.ts`: each
 * finder collects every node carrying a given revision id so the resolver
 * can clear/restore all of them in one PM transaction (one undo step).
 * Split out of `comments.ts` to keep that file under the repo `max-lines`
 * cap — no behavior lives here beyond position collection and the small
 * join/clear mutations the resolver applies.
 *
 * @packageDocumentation
 */

import type { Transaction } from 'prosemirror-state';
import type { EditorState } from 'prosemirror-state';

export interface ParagraphMarkSite {
  /** Position immediately before the paragraph's open tag. */
  pos: number;
  /** The paragraph node carrying the revision attr. */
  // Kept as `any` here to avoid the Node import cycle; callers handle typing.
  node: import('prosemirror-model').Node;
  kind: ParagraphMarkKind;
}

/**
 * The four `EG_ParaRPrTrackChanges` paragraph-mark markers. The move pair
 * (`pPrMoveFrom` / `pPrMoveTo`) resolves exactly like the ins/del pair: a
 * moved-away pilcrow behaves like a deleted one, a moved-to pilcrow like an
 * inserted one.
 */
export type ParagraphMarkKind = 'pPrIns' | 'pPrDel' | 'pPrMoveFrom' | 'pPrMoveTo';

/** Whether the marker denotes an *insertion*-like edit (accept clears, reject joins). */
export function isParagraphMarkInsertionLike(kind: ParagraphMarkKind): boolean {
  return kind === 'pPrIns' || kind === 'pPrMoveTo';
}

export interface ParagraphPropertyChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** Index into the paragraph's `pPrChange` array (since multiple authors can stack). */
  entryIndex: number;
  /** The prior `ParagraphFormatting` snapshot from the matching entry. */
  prior: import('../../types/document').ParagraphFormatting | undefined;
  /** The post-change snapshot, when present — used to detect numbering the change added. */
  current: import('../../types/document').ParagraphFormatting | undefined;
}

export interface ParagraphMarkPropertyChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** Index into the paragraph's `paraRPrChange` array. */
  entryIndex: number;
  /** The prior paragraph-mark rPr snapshot from the matching entry. */
  prior: import('../../types/document').TextFormatting | undefined;
}

export interface SectionPropertyChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** The prior section-properties snapshot from the matching entry. */
  prior: import('../../types/document').SectionProperties | undefined;
}

export interface RevisionChangeSite {
  /** Start of the marked range. */
  from: number;
  /** End of the marked range. */
  to: number;
  /** The node carrying the `revision_change` mark. */
  // Kept as `any` here to avoid the Node import cycle; callers handle typing.
  node: import('prosemirror-model').Node;
  /** The stacked session this site resolves (numeric `w:id`). */
  entryRevisionId: number;
  /** Author/date of that session (numeric ids are not author-scoped). */
  entryAuthor: string;
  entryDate: string | null;
  /** The prior run-formatting snapshot from the matching session. */
  prior: import('../../types/document').TextFormatting | undefined;
  /** Whether the session is the mark's latest (vs a `priorStack` entry). */
  isLatest: boolean;
}

export interface TableRowSite {
  pos: number;
  node: import('prosemirror-model').Node;
  kind: 'trIns' | 'trDel';
}

export interface TableCellMarkerSite {
  pos: number;
  node: import('prosemirror-model').Node;
  cellKind: 'ins' | 'del' | 'merge';
}

export interface NumberingChangeSite {
  /** Position immediately before the paragraph's open tag. */
  pos: number;
  /** The paragraph node carrying the `numPrIns` attr. */
  node: import('prosemirror-model').Node;
}

/**
 * Walk the document and collect every paragraph that carries a paragraph-mark
 * revision attr (`pPrIns`, `pPrDel`, `pPrMoveFrom`, `pPrMoveTo`) with the
 * given revision id.
 */
export function findParagraphMarkSites(
  state: EditorState,
  revisionId: number
): ParagraphMarkSite[] {
  const sites: ParagraphMarkSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return;
    for (const kind of ['pPrIns', 'pPrDel', 'pPrMoveFrom', 'pPrMoveTo'] as const) {
      const info = node.attrs[kind] as { revisionId: number } | null;
      if (info && info.revisionId === revisionId) {
        sites.push({ pos, node, kind });
      }
    }
  });
  return sites;
}

/**
 * Walk the document for paragraph nodes whose `pPrChange` array has an
 * entry with `info.id === revisionId`. Returns one site per matching entry
 * with the entry index for later mutation.
 */
export function findParagraphPropertyChangeSites(
  state: EditorState,
  revisionId: number
): ParagraphPropertyChangeSite[] {
  const sites: ParagraphPropertyChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return;
    const changes = node.attrs.pPrChange as Array<{
      info: { id: number };
      previousFormatting?: unknown;
      currentFormatting?: unknown;
    }> | null;
    if (!Array.isArray(changes)) return;
    changes.forEach((entry, idx) => {
      // Defensive: skip malformed entries (no info, non-numeric id) so a
      // bad attr cannot crash the resolver.
      if (!entry?.info || typeof entry.info.id !== 'number') return;
      if (entry.info.id === revisionId) {
        sites.push({
          pos,
          node,
          entryIndex: idx,
          prior: entry.previousFormatting as
            | import('../../types/document').ParagraphFormatting
            | undefined,
          current: entry.currentFormatting as
            | import('../../types/document').ParagraphFormatting
            | undefined,
        });
      }
    });
  });
  return sites;
}

/**
 * Walk the document for paragraph nodes whose `paraRPrChange` array has an
 * entry with `info.id === revisionId` (CT_ParaRPrChange — formatting of the
 * paragraph-mark glyph itself, distinct from run `rPrChange`).
 */
export function findParagraphMarkPropertyChangeSites(
  state: EditorState,
  revisionId: number
): ParagraphMarkPropertyChangeSite[] {
  const sites: ParagraphMarkPropertyChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return;
    const changes = node.attrs.paraRPrChange as Array<{
      info: { id: number };
      previousFormatting?: unknown;
    }> | null;
    if (!Array.isArray(changes)) return;
    changes.forEach((entry, idx) => {
      if (!entry?.info || typeof entry.info.id !== 'number') return;
      if (entry.info.id === revisionId) {
        sites.push({
          pos,
          node,
          entryIndex: idx,
          prior: entry.previousFormatting as
            | import('../../types/document').TextFormatting
            | undefined,
        });
      }
    });
  });
  return sites;
}

/**
 * Walk the document for paragraph nodes whose pPr-level
 * `_sectionProperties.sectPrChange` carries `info.id === revisionId`.
 * Body-level `sectPrChange` lives on the document's final section
 * properties outside the PM doc and is not addressable here.
 */
export function findSectionPropertyChangeSites(
  state: EditorState,
  revisionId: number
): SectionPropertyChangeSite[] {
  const sites: SectionPropertyChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return;
    const sectPrChange = (
      node.attrs._sectionProperties as {
        sectPrChange?: {
          info: { id: number };
          previousSectionProperties?: import('../../types/document').SectionProperties;
        };
      } | null
    )?.sectPrChange;
    if (sectPrChange?.info?.id === revisionId) {
      sites.push({ pos, node, prior: sectPrChange.previousSectionProperties });
    }
  });
  return sites;
}

/** Find every inline `insertion`/`deletion` mark range with the given id. */
export function findInlineMarkSites(
  state: EditorState,
  revisionId: number
): Array<{ from: number; to: number; markName: 'insertion' | 'deletion' }> {
  const sites: Array<{ from: number; to: number; markName: 'insertion' | 'deletion' }> = [];
  const insertionType = state.schema.marks.insertion;
  const deletionType = state.schema.marks.deletion;
  state.doc.descendants((node, pos) => {
    // Text AND inline atoms (image, shape) can carry tracked-change marks, so
    // rejecting an inserted picture removes it just like inserted text.
    if (!node.isInline) return;
    for (const mark of node.marks) {
      if (
        (insertionType && mark.type === insertionType) ||
        (deletionType && mark.type === deletionType)
      ) {
        if (mark.attrs.revisionId === revisionId) {
          const markName: 'insertion' | 'deletion' =
            mark.type === insertionType ? 'insertion' : 'deletion';
          // Coalesce contiguous siblings sharing the same id.
          const last = sites[sites.length - 1];
          if (last && last.markName === markName && last.to === pos) {
            last.to = pos + node.nodeSize;
          } else {
            sites.push({ from: pos, to: pos + node.nodeSize, markName });
          }
        }
      }
    }
  });
  return sites;
}

/**
 * Walk the document for inline nodes carrying a `revision_change` mark with
 * a stacked session whose `revisionId` matches (run-level `w:rPrChange` —
 * Phase 3). One site per contiguous sibling run sharing the session triple;
 * the session's `prior` rides along for the reject path. Numeric ids are
 * not author-scoped, so author/date ride along for the entry check.
 */
export function findRevisionChangeSites(
  state: EditorState,
  revisionId: number
): RevisionChangeSite[] {
  const sites: RevisionChangeSite[] = [];
  const markType = state.schema.marks.revision_change;
  if (!markType) return sites;
  state.doc.descendants((node, pos) => {
    if (!node.isInline) return;
    for (const mark of node.marks) {
      if (mark.type !== markType) continue;
      const stack =
        (mark.attrs.priorStack as Array<{
          revisionId: unknown;
          author: unknown;
          date: unknown;
          prior: unknown;
        }> | null) ?? [];
      const sessions: Array<{
        revisionId: unknown;
        author: unknown;
        date: unknown;
        prior: unknown;
        isLatest: boolean;
      }> = [
        ...stack.map((s) => ({
          revisionId: s?.revisionId,
          author: s?.author,
          date: s?.date,
          prior: s?.prior,
          isLatest: false as const,
        })),
        {
          revisionId: mark.attrs.revisionId,
          author: mark.attrs.author,
          date: mark.attrs.date,
          prior: mark.attrs.prior,
          isLatest: true as const,
        },
      ];
      for (const session of sessions) {
        if (session.revisionId !== revisionId) continue;
        const author = (session.author as string) || '';
        const date = (session.date as string | null) ?? null;
        const prior = (session.prior as RevisionChangeSite['prior']) ?? undefined;
        // Coalesce contiguous siblings ONLY when the whole session triple
        // matches (numeric ids are not author-scoped) AND the prior is
        // equal: adjacent nodes from one op can carry different priors
        // (different pre-edit states), and restoring one node's prior onto
        // its neighbor would plant foreign formatting (T27-07). Priors are
        // canonicalized (sorted keys), so JSON is a stable comparator.
        const priorKey = JSON.stringify(prior ?? null);
        const last = sites[sites.length - 1];
        if (
          last &&
          last.entryRevisionId === revisionId &&
          last.entryAuthor === author &&
          last.entryDate === date &&
          last.to === pos &&
          JSON.stringify(last.prior ?? null) === priorKey
        ) {
          last.to = pos + node.nodeSize;
        } else {
          sites.push({
            from: pos,
            to: pos + node.nodeSize,
            node,
            entryRevisionId: revisionId,
            entryAuthor: author,
            entryDate: date,
            prior,
            isLatest: session.isLatest,
          });
        }
      }
    }
  });
  return sites;
}

/**
 * Whether a `revision_change` mark carries the session a site resolved
 * (latest or stacked). Guards the reject walk against mapped positions
 * landing on a node whose mark no longer holds that session.
 */
export function markHasSession(
  mark: import('prosemirror-model').Mark,
  site: Pick<RevisionChangeSite, 'entryRevisionId' | 'entryAuthor' | 'entryDate'>
): boolean {
  if (
    mark.attrs.revisionId === site.entryRevisionId &&
    mark.attrs.author === site.entryAuthor &&
    ((mark.attrs.date as string | null) ?? null) === site.entryDate
  ) {
    return true;
  }
  const stack =
    (mark.attrs.priorStack as Array<{
      revisionId: unknown;
      author: unknown;
      date: unknown;
    }> | null) ?? [];
  return stack.some(
    (s) =>
      s?.revisionId === site.entryRevisionId &&
      (s?.author as string) === site.entryAuthor &&
      ((s?.date as string | null) ?? null) === site.entryDate
  );
} /**
 * Remove one stacked `revision_change` session from every mark in
 * `[from, to)`. When the removed session was the last remaining entry the
 * mark itself is dropped; otherwise the mark is rewritten with the surviving
 * stack (new latest = last survivor). Mark-only steps — positions stay
 * valid, no mapping needed.
 */
export function removeRevisionChangeEntry(
  tr: Transaction,
  from: number,
  to: number,
  revisionId: number,
  author: string,
  date: string | null
): void {
  const markType = tr.doc.type.schema.marks.revision_change;
  if (!markType) return;
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline) return true;
    const mark = node.marks.find((m) => m.type === markType);
    if (!mark) return false;
    const stack =
      (mark.attrs.priorStack as Array<{
        revisionId: unknown;
        author: unknown;
        date: unknown;
        prior: unknown;
      }> | null) ?? [];
    const same = (id: unknown, a: unknown, d: unknown): boolean =>
      id === revisionId && (a as string) === author && ((d as string | null) ?? null) === date;
    const nextStack = stack.filter((s) => !same(s?.revisionId, s?.author, s?.date));
    const latestMatches = same(mark.attrs.revisionId, mark.attrs.author, mark.attrs.date);
    if (nextStack.length === stack.length && !latestMatches) return false;
    const end = pos + node.nodeSize;
    if (latestMatches) {
      if (nextStack.length === 0) {
        tr.removeMark(pos, end, markType);
        return false;
      }
      // Promote the newest survivor to latest (stack is oldest-first).
      const promoted = nextStack[nextStack.length - 1]!;
      tr.removeMark(pos, end, markType);
      tr.addMark(
        pos,
        end,
        markType.create({
          revisionId: promoted.revisionId,
          author: promoted.author,
          date: promoted.date,
          prior: promoted.prior,
          priorStack: nextStack.length > 1 ? nextStack.slice(0, -1) : null,
        })
      );
    } else {
      tr.removeMark(pos, end, markType);
      tr.addMark(
        pos,
        end,
        markType.create({
          revisionId: mark.attrs.revisionId,
          author: mark.attrs.author,
          date: mark.attrs.date,
          prior: mark.attrs.prior,
          priorStack: nextStack.length > 0 ? nextStack : null,
        })
      );
    }
    return false;
  });
}

/**
 * Join paragraph at position `paraStart` (start-of-open-tag) with the
 * following sibling paragraph. The joined paragraph inherits the
 * SECOND paragraph's pPr (matches Word: the surviving mark wins). Both
 * paragraphs must exist; caller checks.
 */
export function joinParagraphWithNext(
  tr: Transaction,
  paraStart: number,
  options: { inheritFromSecond: boolean }
): void {
  const para = tr.doc.nodeAt(paraStart);
  if (!para) return;
  const nextParaStart = paraStart + para.nodeSize;
  const nextPara = tr.doc.nodeAt(nextParaStart);
  if (!nextPara || nextPara.type.name !== 'paragraph') return;
  // Per-OOXML: rejecting a paragraph-mark insertion (or accepting a deletion)
  // collapses the boundary; the resulting paragraph's properties come from
  // the SECOND paragraph (the one whose mark survives the join).
  if (options.inheritFromSecond) {
    // Replace para's attrs with nextPara's attrs first, then join.
    tr.setNodeMarkup(paraStart, undefined, {
      ...nextPara.attrs,
      pPrIns: null,
      pPrDel: null,
      pPrMoveFrom: null,
      pPrMoveTo: null,
    });
  }
  // `tr.join(pos)` joins the block ending immediately before `pos` with
  // the block starting at `pos`. `nextParaStart` is between the two paragraphs.
  tr.join(nextParaStart);
}

/** Clear a paragraph-mark revision attr on the paragraph at `paraStart`. */
export function clearParagraphMarkRevision(
  tr: Transaction,
  paraStart: number,
  kind: ParagraphMarkKind
): void {
  const para = tr.doc.nodeAt(paraStart);
  if (!para) return;
  const newAttrs = { ...para.attrs };
  newAttrs[kind] = null;
  tr.setNodeMarkup(paraStart, undefined, newAttrs);
}

/**
 * Remove a `pPrChange` entry by array index from the paragraph at `paraStart`.
 * If the array becomes empty, the attr is set to `null` so PM treats it as
 * absent on save.
 */
export function clearParagraphPropertyChangeEntry(
  tr: Transaction,
  paraStart: number,
  entryIndex: number
): void {
  const para = tr.doc.nodeAt(paraStart);
  if (!para) return;
  const existing = para.attrs.pPrChange as Array<unknown> | null;
  if (!Array.isArray(existing) || entryIndex < 0 || entryIndex >= existing.length) return;
  const next = existing.slice();
  next.splice(entryIndex, 1);
  tr.setNodeMarkup(paraStart, undefined, {
    ...para.attrs,
    pPrChange: next.length > 0 ? next : null,
  });
}

/**
 * Remove a `paraRPrChange` entry by array index from the paragraph at `paraStart`.
 * If the array becomes empty, the attr is set to `null` so PM treats it as
 * absent on save.
 */
export function clearParagraphMarkPropertyChangeEntry(
  tr: Transaction,
  paraStart: number,
  entryIndex: number
): void {
  const para = tr.doc.nodeAt(paraStart);
  if (!para) return;
  const existing = para.attrs.paraRPrChange as Array<unknown> | null;
  if (!Array.isArray(existing) || entryIndex < 0 || entryIndex >= existing.length) return;
  const next = existing.slice();
  next.splice(entryIndex, 1);
  tr.setNodeMarkup(paraStart, undefined, {
    ...para.attrs,
    paraRPrChange: next.length > 0 ? next : null,
  });
}

/** Clear the pPr-level `sectPrChange` on the paragraph at `paraStart`, keeping the rest of `_sectionProperties`. */
export function clearSectionPropertyChange(tr: Transaction, paraStart: number): void {
  const para = tr.doc.nodeAt(paraStart);
  if (!para) return;
  const sectProps = para.attrs._sectionProperties as Record<string, unknown> | null;
  if (!sectProps || !('sectPrChange' in sectProps)) return;
  const { sectPrChange: _dropped, ...rest } = sectProps;
  void _dropped;
  tr.setNodeMarkup(paraStart, undefined, { ...para.attrs, _sectionProperties: rest });
}

/**
 * Walk the document for paragraph nodes carrying a tracked list-assignment
 * insertion (`w:pPr/w:numPr/w:ins`, `CT_NumPr`, wml.xsd:1004) with the given
 * revision id.
 */
export function findNumberingChangeSites(
  state: EditorState,
  revisionId: number
): NumberingChangeSite[] {
  const sites: NumberingChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return;
    const info = node.attrs.numPrIns as { revisionId: number } | null;
    if (info && info.revisionId === revisionId) sites.push({ pos, node });
  });
  return sites;
}

/**
 * Resolve every tracked list-assignment insertion sharing `revisionId`.
 *
 * `accept` clears the marker and keeps the numbering (the accepted state —
 * the paragraph stays a list item).
 *
 * `reject` clears the marker AND removes the inserted numbering. The schema
 * gives `w:ins` no prior-state child and `CT_NumPr` has no `del` member, so
 * the pre-change numbering is read from the paragraph's newest `w:pPrChange`
 * snapshot when the document carries one; otherwise the paragraph had no
 * numbering and `numPr` is dropped. Returns `true` when at least one site
 * resolved.
 */
export function resolveNumberingChange(
  tr: Transaction,
  state: EditorState,
  revisionId: number,
  mode: 'accept' | 'reject'
): boolean {
  const sites = findNumberingChangeSites(state, revisionId);
  if (sites.length === 0) return false;
  let resolved = false;
  for (const site of sites) {
    const pos = tr.mapping.map(site.pos);
    const live = tr.doc.nodeAt(pos);
    if (!live || live.type.name !== 'paragraph') continue;
    const marker = live.attrs.numPrIns as { revisionId: number } | null;
    if (marker?.revisionId !== revisionId) continue;

    if (mode === 'accept') {
      tr.setNodeMarkup(pos, undefined, { ...live.attrs, numPrIns: null });
      resolved = true;
      continue;
    }

    const priorNumPr = priorNumberingOf(live.attrs.pPrChange);
    const next: Record<string, unknown> = {
      ...live.attrs,
      numPr: priorNumPr,
      numPrIns: null,
    };
    if (priorNumPr == null) {
      // No numbering survives — drop the derived marker hints too, or a stale
      // glyph would keep painting on a now-plain paragraph.
      next.listIsBullet = null;
      next.listNumFmt = null;
      next.listMarker = null;
    }
    tr.setNodeMarkup(pos, undefined, next);
    resolved = true;
  }
  return resolved;
}

/**
 * The numbering in effect before a tracked list-assignment insertion — read
 * from the newest `w:pPrChange` full-snapshot prior (absence of `numPr` in a
 * prior snapshot means "no numbering" per `CT_PPrBase`). `null` when the
 * paragraph carries no snapshot at all.
 */
function priorNumberingOf(pPrChange: unknown): { numId?: number; ilvl?: number } | null {
  if (!Array.isArray(pPrChange) || pPrChange.length === 0) return null;
  const newest = pPrChange[pPrChange.length - 1] as {
    previousFormatting?: { numPr?: { numId?: number; ilvl?: number } | null };
  };
  const numPr = newest?.previousFormatting?.numPr;
  if (!numPr || typeof numPr !== 'object') return null;
  return { numId: numPr.numId, ilvl: numPr.ilvl };
}

/** Find every table row carrying `trIns` or `trDel` with the given id. */
export function findTableRowSites(state: EditorState, revisionId: number): TableRowSite[] {
  const sites: TableRowSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'tableRow') return;
    const ins = node.attrs.trIns as { revisionId: number } | null;
    const del = node.attrs.trDel as { revisionId: number } | null;
    if (ins && ins.revisionId === revisionId) sites.push({ pos, node, kind: 'trIns' });
    if (del && del.revisionId === revisionId) sites.push({ pos, node, kind: 'trDel' });
  });
  return sites;
}

/** Find every table cell carrying `cellMarker` with the given id. */
export function findTableCellMarkerSites(
  state: EditorState,
  revisionId: number
): TableCellMarkerSite[] {
  const sites: TableCellMarkerSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'tableCell' && node.type.name !== 'tableHeader') return;
    const m = node.attrs.cellMarker as {
      kind: 'ins' | 'del' | 'merge';
      info: { revisionId: number };
    } | null;
    if (m?.info?.revisionId === revisionId) {
      sites.push({ pos, node, cellKind: m.kind });
    }
  });
  return sites;
}

export interface TableRowPropertyChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** Index into the row's `trPrChange` array (multiple authors can stack). */
  entryIndex: number;
  /** The prior `TableRowFormatting` snapshot from the matching entry. */
  prior: import('../../types/content/trackedChange').TableRowPropertyChange['previousFormatting'];
}

export interface TableRowExceptionsChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** Index into the row's `tblPrExChange` array. */
  entryIndex: number;
  /** The prior `TableFormatting` snapshot from the matching entry. */
  prior: import('../../types/content/trackedChange').TableExceptionsPropertyChange['previousFormatting'];
}

export interface TableCellPropertyChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** Index into the cell's `tcPrChange` array. */
  entryIndex: number;
  /** The prior `TableCellFormatting` snapshot from the matching entry. */
  prior: import('../../types/content/trackedChange').TableCellPropertyChange['previousFormatting'];
}

export interface TablePropertyChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** Index into the table's `tblPrChange` array. */
  entryIndex: number;
  /** The prior `TableFormatting` snapshot from the matching entry. */
  prior: import('../../types/content/trackedChange').TablePropertyChange['previousFormatting'];
}

export interface TableGridChangeSite {
  pos: number;
  node: import('prosemirror-model').Node;
  /** The prior grid (column widths in twips) from the `tblGridChange` marker. */
  prior: number[];
}

/**
 * Walk the document for `tableRow` nodes whose `trPrChange` array has an
 * entry with `info.id === revisionId`. One site per matching entry.
 */
export function findTableRowPropertyChangeSites(
  state: EditorState,
  revisionId: number
): TableRowPropertyChangeSite[] {
  const sites: TableRowPropertyChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'tableRow') return;
    const changes = node.attrs.trPrChange as Array<{
      info: { id: number };
      previousFormatting?: unknown;
    }> | null;
    if (!Array.isArray(changes)) return;
    changes.forEach((entry, idx) => {
      if (!entry?.info || typeof entry.info.id !== 'number') return;
      if (entry.info.id === revisionId) {
        sites.push({ pos, node, entryIndex: idx, prior: entry.previousFormatting as never });
      }
    });
  });
  return sites;
}

/**
 * Walk the document for `tableRow` nodes whose `tblPrExChange` array
 * (`<w:tblPrExChange>`, stored per-row per `CT_Row`) has a matching entry.
 */
export function findTableRowExceptionsChangeSites(
  state: EditorState,
  revisionId: number
): TableRowExceptionsChangeSite[] {
  const sites: TableRowExceptionsChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'tableRow') return;
    const changes = node.attrs.tblPrExChange as Array<{
      info: { id: number };
      previousFormatting?: unknown;
    }> | null;
    if (!Array.isArray(changes)) return;
    changes.forEach((entry, idx) => {
      if (!entry?.info || typeof entry.info.id !== 'number') return;
      if (entry.info.id === revisionId) {
        sites.push({ pos, node, entryIndex: idx, prior: entry.previousFormatting as never });
      }
    });
  });
  return sites;
}

/**
 * Walk the document for `tableCell`/`tableHeader` nodes whose `tcPrChange`
 * array has an entry with `info.id === revisionId`.
 */
export function findTableCellPropertyChangeSites(
  state: EditorState,
  revisionId: number
): TableCellPropertyChangeSite[] {
  const sites: TableCellPropertyChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'tableCell' && node.type.name !== 'tableHeader') return;
    const changes = node.attrs.tcPrChange as Array<{
      info: { id: number };
      previousFormatting?: unknown;
    }> | null;
    if (!Array.isArray(changes)) return;
    changes.forEach((entry, idx) => {
      if (!entry?.info || typeof entry.info.id !== 'number') return;
      if (entry.info.id === revisionId) {
        sites.push({ pos, node, entryIndex: idx, prior: entry.previousFormatting as never });
      }
    });
  });
  return sites;
}

/**
 * Walk the document for `table` nodes whose `tblPrChange` array has a
 * matching entry.
 */
export function findTablePropertyChangeSites(
  state: EditorState,
  revisionId: number
): TablePropertyChangeSite[] {
  const sites: TablePropertyChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'table') return;
    const changes = node.attrs.tblPrChange as Array<{
      info: { id: number };
      previousFormatting?: unknown;
    }> | null;
    if (!Array.isArray(changes)) return;
    changes.forEach((entry, idx) => {
      if (!entry?.info || typeof entry.info.id !== 'number') return;
      if (entry.info.id === revisionId) {
        sites.push({ pos, node, entryIndex: idx, prior: entry.previousFormatting as never });
      }
    });
  });
  return sites;
}

/**
 * Walk the document for `table` nodes carrying an id-only `tblGridChange`
 * (`CT_TblGridChange` — no author/date on the wire) with the given id.
 */
export function findTableGridChangeSites(
  state: EditorState,
  revisionId: number
): TableGridChangeSite[] {
  const sites: TableGridChangeSite[] = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'table') return;
    const grid = node.attrs.tblGridChange as {
      revisionId: number;
      prior: number[];
    } | null;
    if (grid && grid.revisionId === revisionId) {
      sites.push({ pos, node, prior: Array.isArray(grid.prior) ? grid.prior : [] });
    }
  });
  return sites;
}

/**
 * Remove a property-change array entry by index from the node at `nodeStart`.
 * When the array empties, the attr is set to `null` so PM treats it as absent
 * on save. Shared by every table-level `*Change` array
 * (`trPrChange` / `tblPrExChange` / `tcPrChange` / `tblPrChange`).
 */
export function clearTablePropertyChangeEntry(
  tr: Transaction,
  nodeStart: number,
  attrName: 'trPrChange' | 'tblPrExChange' | 'tcPrChange' | 'tblPrChange',
  entryIndex: number
): void {
  const target = tr.doc.nodeAt(nodeStart);
  if (!target) return;
  const existing = target.attrs[attrName] as Array<unknown> | null;
  if (!Array.isArray(existing) || entryIndex < 0 || entryIndex >= existing.length) return;
  const next = existing.slice();
  next.splice(entryIndex, 1);
  tr.setNodeMarkup(nodeStart, undefined, {
    ...target.attrs,
    [attrName]: next.length > 0 ? next : null,
  });
}
