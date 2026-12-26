import { describe, test, expect } from 'bun:test';
import type { DocumentBody, Paragraph } from '@xcrong/docx-editor-core/headless';
import { DocxReviewer } from '../DocxReviewer';
import { makeRun, makeParagraphFrom, makeReviewer } from './_helpers';

// T32 (issue #184): agents-side accept/reject for tracked list-assignment
// insertions (`<w:pPr><w:numPr><w:ins/>`). Mirrors the PM counterpart in
// `core/prosemirror/commands/numbering-change-accept.test.ts`: accept keeps
// the numbering, reject removes it (restoring a sibling `w:pPrChange` prior
// `numPr` when the paragraph carries one).

function paras(reviewer: DocxReviewer): Paragraph[] {
  const body = reviewer.toDocument().package.document as DocumentBody;
  return body.content.filter((b): b is Paragraph => b.type === 'paragraph');
}

const marker = { id: 12, author: 'Jane', date: '2024-01-01T00:00:00Z' };

function numbered(extra: Partial<Paragraph> = {}): Paragraph {
  return {
    ...makeParagraphFrom([makeRun('Item')]),
    formatting: { numPr: { numId: 1, ilvl: 0 } },
    ...extra,
  };
}

describe('structural accept/reject — numbering changes', () => {
  test('getChanges reports the numbering revision', () => {
    const reviewer = makeReviewer([numbered({ numPrIns: marker })]);
    const changes = reviewer.getChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ id: 12, type: 'numberingChange', author: 'Jane' });
  });

  test('accept clears the marker and keeps the numbering', () => {
    const reviewer = makeReviewer([numbered({ numPrIns: marker })]);
    reviewer.acceptChange(12);
    const para = paras(reviewer)[0]!;
    expect(para.numPrIns).toBeUndefined();
    expect(para.formatting?.numPr).toEqual({ numId: 1, ilvl: 0 });
  });

  test('reject drops the inserted numbering when there is no prior snapshot', () => {
    const reviewer = makeReviewer([numbered({ numPrIns: marker })]);
    reviewer.rejectChange(12);
    const para = paras(reviewer)[0]!;
    expect(para.numPrIns).toBeUndefined();
    expect(para.formatting?.numPr).toBeUndefined();
  });

  test('reject restores the prior numbering from a sibling pPrChange snapshot', () => {
    const reviewer = makeReviewer([
      numbered({
        formatting: { numPr: { numId: 2, ilvl: 0 }, alignment: 'center' },
        numPrIns: marker,
        propertyChanges: [
          {
            type: 'paragraphPropertyChange',
            info: { id: 11, author: 'Bob', date: '2024-01-01T00:00:00Z' },
            previousFormatting: { numPr: { numId: 5, ilvl: 0 }, alignment: 'left' },
          },
        ],
      }),
    ]);
    reviewer.rejectChange(12);
    const para = paras(reviewer)[0]!;
    expect(para.numPrIns).toBeUndefined();
    expect(para.formatting?.numPr).toEqual({ numId: 5, ilvl: 0 });
    // The unrelated pPrChange revision survives the numbering reject.
    expect(para.propertyChanges).toHaveLength(1);
  });

  test('rejectAll resolves the numbering revision', () => {
    const reviewer = makeReviewer([numbered({ numPrIns: marker })]);
    reviewer.rejectAll();
    const para = paras(reviewer)[0]!;
    expect(para.numPrIns).toBeUndefined();
    expect(para.formatting?.numPr).toBeUndefined();
  });
});
