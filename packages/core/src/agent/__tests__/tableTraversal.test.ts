/**
 * Malformed-table hardening for the agent layer.
 *
 * Untrusted DOCX input can yield a `Table` whose `rows`, `row.cells`, or
 * `cell.content` arrays are missing. Every agent table walker must stay total
 * (0 / '' / [] / no-op edit) instead of throwing a TypeError.
 */

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseDocx } from '../../docx/parser';
import type { BlockContent, Document, Paragraph, Table } from '../../types/document';
import {
  getBodyCharacterCount,
  getBodyText,
  getBodyWordCount,
  getTableCharacterCount,
  getTableText,
  getTableWordCount,
} from '../text-utils';
import { buildSelectionContext, getAgentContext } from '../context';
import { createAgentFromDocument } from '../DocumentAgent';
import { findContentControls } from '../contentControls';
import { addRepeatingSectionItem } from '../repeatingSection';
import { executeApplyVariables } from '../executor/variableCommands';
import { iterateTableCellBlocks, iterateTableCells, iterateTableRows } from '../table-traversal';

function para(text: string): Paragraph {
  return {
    type: 'paragraph',
    content: [{ type: 'run', content: [{ type: 'text', text }] }],
  };
}

function docWithBody(content: BlockContent[]): Document {
  return { package: { document: { content } } };
}

/** A Table carrying no rows array, no cells array, or no cell content array. */
const MALFORMED_TABLES: [name: string, table: Table, rowCount: number, cellCount: number][] = [
  ['missing rows', { type: 'table' } as unknown as Table, 0, 0],
  ['missing cells', { type: 'table', rows: [{ type: 'tableRow' }] } as unknown as Table, 1, 0],
  [
    'missing cell content',
    {
      type: 'table',
      rows: [{ type: 'tableRow', cells: [{ type: 'tableCell' }] }],
    } as unknown as Table,
    1,
    1,
  ],
];

describe('tolerant table traversal', () => {
  for (const [name, table, rowCount, cellCount] of MALFORMED_TABLES) {
    describe(name, () => {
      test('traversal helpers read it as empty', () => {
        expect([...iterateTableRows(table)].length).toBe(rowCount);
        expect([...iterateTableCells(table)].length).toBe(cellCount);
        expect([...iterateTableCellBlocks(table)]).toEqual([]);
        expect(getTableText(table)).toBe('');
        expect(getTableWordCount(table)).toBe(0);
        expect(getTableCharacterCount(table)).toBe(0);
      });

      test('body text/count walkers ignore it', () => {
        const body = docWithBody([para('hello'), table]).package.document;
        expect(getBodyText(body).trim()).toBe('hello');
        expect(getBodyWordCount(body)).toBe(1);
        expect(getBodyCharacterCount(body)).toBe(5);
      });

      test('agent context and selection context stay total', () => {
        const doc = docWithBody([para('hello'), table]);
        const ctx = getAgentContext(doc);
        expect(ctx.wordCount).toBe(1);
        expect(ctx.characterCount).toBe(5);
        const selection = buildSelectionContext(
          doc,
          { start: { paragraphIndex: 0, offset: 0 }, end: { paragraphIndex: 0, offset: 5 } },
          { includeSuggestions: false }
        );
        expect(selection.selectedText).toBe('hello');
        expect(selection.inTable).toBe(false);
      });

      test('DocumentAgent text extraction stays total', () => {
        const agent = createAgentFromDocument(docWithBody([para('hello'), table]));
        expect(agent.getText().trim()).toBe('hello');
        expect(agent.getWordCount()).toBe(1);
      });

      test('content-control discovery and variable substitution skip it', () => {
        const doc = docWithBody([para('hello {name}'), table]);
        expect(findContentControls(doc)).toEqual([]);
        const next = executeApplyVariables(doc, {
          type: 'applyVariables',
          values: { name: 'world' },
        });
        expect(next.package.document.content.length).toBe(2);
        expect(getBodyText(next.package.document).trim()).toBe('hello world');
      });
    });
  }
});

describe('tolerant table traversal reaches past malformed tables', () => {
  test('maxControlId walk tolerates a malformed table beside a repeating section', async () => {
    const buf = readFileSync(
      join(import.meta.dir, '../../../../../e2e/fixtures/block-sdt-repeating.docx')
    );
    const doc = await parseDocx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    for (const [, table] of MALFORMED_TABLES) {
      doc.package.document.content.push(table);
    }
    // addRepeatingSectionItem walks the whole body to mint a fresh w:id.
    const next = addRepeatingSectionItem(doc, { tag: 'rows' });
    expect(next.package.document.content.length).toBe(doc.package.document.content.length);
  });
});
