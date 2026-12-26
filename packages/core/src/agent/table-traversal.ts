/**
 * Tolerant table traversal for the agent layer.
 *
 * External DOCX input is untrusted: a parsed `Table` can carry a missing
 * `rows` array, a row without `cells`, or a cell without `content`. Every
 * agent table walker routes through these generators so a malformed table
 * yields `0` / `''` / an empty walk instead of throwing mid-traversal.
 */

import type { Paragraph, Table, TableCell, TableRow } from '../types/document';

/** Rows of a table in order, treating a missing `rows` array as empty. */
export function* iterateTableRows(table: Table): Generator<TableRow> {
  yield* table.rows ?? [];
}

/** Cells of a table in row-major order, treating missing `rows`/`cells` arrays as empty. */
export function* iterateTableCells(table: Table): Generator<TableCell> {
  for (const row of iterateTableRows(table)) {
    yield* row.cells ?? [];
  }
}

/**
 * Cell content blocks of a table in row-major order, treating missing
 * `rows`/`cells`/`content` arrays as empty. Nested tables come back as
 * ordinary blocks — callers recurse when they need depth-first coverage.
 */
export function* iterateTableCellBlocks(table: Table): Generator<Paragraph | Table> {
  for (const cell of iterateTableCells(table)) {
    yield* cell.content ?? [];
  }
}
