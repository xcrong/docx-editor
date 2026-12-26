import { describe, test, expect } from 'bun:test';
import { buildSelectionContext as buildSelectionContextFromContext } from '../context';
import { buildSelectionContext, getSelectionFormattingSummary } from '../selectionContext';
import type { Document, Paragraph, Table } from '../../types/document';

function para(text: string): Paragraph {
  return {
    type: 'paragraph',
    content: [{ type: 'run', content: [{ type: 'text', text }] }],
  };
}

function tableWith(...cellTexts: string[]): Table {
  return {
    type: 'table',
    rows: [
      {
        type: 'tableRow',
        cells: cellTexts.map((text) => ({
          type: 'tableCell',
          content: [para(text)],
        })),
      },
    ],
  };
}

function docWithBody(content: Document['package']['document']['content']): Document {
  return { package: { document: { content } } };
}

describe('buildSelectionContextFromContext inTable', () => {
  test('false for a plain top-level paragraph (no tables)', () => {
    const doc = docWithBody([para('hello world')]);
    const ctx = buildSelectionContextFromContext(
      doc,
      { start: { paragraphIndex: 0, offset: 0 }, end: { paragraphIndex: 0, offset: 5 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(false);
    expect(ctx.selectedText).toBe('hello');
  });

  test('true for a selection inside a table cell', () => {
    const doc = docWithBody([para('before'), tableWith('cell one', 'cell two')]);
    // Flattened order: 0 = 'before', 1 = 'cell one', 2 = 'cell two'
    const ctx = buildSelectionContextFromContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 4 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(true);
    expect(ctx.selectedText).toBe('cell');
  });

  test('true when a multi-paragraph range touches a table', () => {
    const doc = docWithBody([para('before'), tableWith('cell one')]);
    const ctx = buildSelectionContextFromContext(
      doc,
      { start: { paragraphIndex: 0, offset: 0 }, end: { paragraphIndex: 1, offset: 4 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(true);
  });

  test('false when a table exists but the selection is outside it', () => {
    const doc = docWithBody([tableWith('cell one'), para('after')]);
    // Flattened order: 0 = 'cell one', 1 = 'after'
    const ctx = buildSelectionContextFromContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 5 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(false);
    expect(ctx.selectedText).toBe('after');
  });

  test('true for nested table cell paragraphs', () => {
    const inner = tableWith('nested');
    const outer: Table = {
      type: 'table',
      rows: [
        {
          type: 'tableRow',
          cells: [{ type: 'tableCell', content: [para('outer cell'), inner] }],
        },
      ],
    };
    const doc = docWithBody([outer]);
    // Flattened order: 0 = 'outer cell', 1 = 'nested'
    const ctx = buildSelectionContextFromContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 6 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(true);
    expect(ctx.selectedText).toBe('nested');
  });

  test('does not crash on empty cells and empty tables', () => {
    const emptyCell: Table = {
      type: 'table',
      rows: [{ type: 'tableRow', cells: [{ type: 'tableCell', content: [] }] }],
    };
    const emptyTable: Table = { type: 'table', rows: [] };
    const doc = docWithBody([para('before'), emptyCell, emptyTable, para('after')]);
    // Flattened order: 0 = 'before', 1 = 'after' (no cell paragraphs)
    const ctx = buildSelectionContextFromContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 5 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(false);
    expect(ctx.selectedText).toBe('after');
  });
});

describe('selectionContext buildSelectionContext table-aware addressing', () => {
  test('resolves a selection inside a table cell and reports inTable', () => {
    const doc = docWithBody([para('before'), tableWith('cell one', 'cell two')]);
    // Flattened order: 0 = 'before', 1 = 'cell one', 2 = 'cell two'
    const ctx = buildSelectionContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 4 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(true);
    expect(ctx.selectedText).toBe('cell');
    expect(ctx.paragraph.fullText).toBe('cell one');
  });

  test('true when a multi-paragraph range touches a table', () => {
    const doc = docWithBody([para('before'), tableWith('cell one')]);
    const ctx = buildSelectionContext(
      doc,
      { start: { paragraphIndex: 0, offset: 0 }, end: { paragraphIndex: 1, offset: 4 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(true);
  });

  test('false when a table exists but the selection is outside it', () => {
    const doc = docWithBody([tableWith('cell one'), para('after')]);
    // Flattened order: 0 = 'cell one', 1 = 'after'
    const ctx = buildSelectionContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 5 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(false);
    expect(ctx.selectedText).toBe('after');
  });

  test('reaches nested table cell paragraphs', () => {
    const inner = tableWith('nested');
    const outer: Table = {
      type: 'table',
      rows: [
        {
          type: 'tableRow',
          cells: [{ type: 'tableCell', content: [para('outer cell'), inner] }],
        },
      ],
    };
    const doc = docWithBody([outer]);
    // Flattened order: 0 = 'outer cell', 1 = 'nested'
    const ctx = buildSelectionContext(
      doc,
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 6 } },
      { includeSuggestions: false }
    );
    expect(ctx.inTable).toBe(true);
    expect(ctx.selectedText).toBe('nested');
    expect(ctx.paragraph.fullText).toBe('nested');
  });

  test('agrees with context.ts on inTable and selectedText', () => {
    const doc = docWithBody([para('before'), tableWith('cell one', 'cell two'), para('after')]);
    const ranges = [
      { start: { paragraphIndex: 0, offset: 0 }, end: { paragraphIndex: 0, offset: 5 } },
      { start: { paragraphIndex: 1, offset: 0 }, end: { paragraphIndex: 1, offset: 4 } },
      { start: { paragraphIndex: 2, offset: 0 }, end: { paragraphIndex: 2, offset: 5 } },
      { start: { paragraphIndex: 0, offset: 0 }, end: { paragraphIndex: 2, offset: 5 } },
      { start: { paragraphIndex: 1, offset: 5 }, end: { paragraphIndex: 3, offset: 5 } },
    ];
    for (const range of ranges) {
      const fromContext = buildSelectionContextFromContext(doc, range, {
        includeSuggestions: false,
      });
      const fromSelectionContext = buildSelectionContext(doc, range, {
        includeSuggestions: false,
      });
      expect(fromSelectionContext.inTable).toBe(fromContext.inTable);
      expect(fromSelectionContext.selectedText).toBe(fromContext.selectedText);
    }
  });

  test('throws for a paragraph index beyond the flattened list', () => {
    const doc = docWithBody([para('only')]);
    expect(() =>
      buildSelectionContext(doc, {
        start: { paragraphIndex: 1, offset: 0 },
        end: { paragraphIndex: 1, offset: 1 },
      })
    ).toThrow();
  });

  test('getSelectionFormattingSummary reaches table cell paragraphs', () => {
    const boldCell: Paragraph = {
      type: 'paragraph',
      content: [
        { type: 'run', content: [{ type: 'text', text: 'cell one' }], formatting: { bold: true } },
      ],
    };
    const doc: Document = {
      package: {
        document: {
          content: [
            {
              type: 'table',
              rows: [{ type: 'tableRow', cells: [{ type: 'tableCell', content: [boldCell] }] }],
            },
          ],
        },
      },
    };
    // Flattened order: 0 = the bold cell paragraph
    const summary = getSelectionFormattingSummary(doc, {
      start: { paragraphIndex: 0, offset: 0 },
      end: { paragraphIndex: 0, offset: 8 },
    });
    expect(summary.allFormatting).toHaveLength(1);
    expect(summary.predominant.bold).toBe(true);
  });
});
