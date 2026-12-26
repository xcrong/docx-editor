import { describe, expect, test } from 'bun:test';
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import type { Transaction } from 'prosemirror-state';
import {
  acceptAllChanges,
  acceptChangeById,
  acceptChangesInRange,
  rejectAllChanges,
  rejectChangeById,
  rejectChangesInRange,
} from './comments';
import { extractTrackedChanges } from '../utils/extractTrackedChanges';

// T32 (issue #184): accept/reject for tracked list-assignment insertions
// (`<w:pPr><w:numPr><w:ins/>`, CT_NumPr, wml.xsd:1004).
//
// accept → clear the marker, keep the numbering (the accepted list state).
// reject → clear the marker and remove the inserted numbering, reverting to
//          the sibling `w:pPrChange` prior `numPr` when the document carries
//          one (the schema has no `numPr/del` and `w:ins` has no prior child).

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      attrs: {
        numPr: { default: null },
        numPrIns: { default: null },
        listIsBullet: { default: null },
        listNumFmt: { default: null },
        listMarker: { default: null },
        pPrChange: { default: null },
      },
      toDOM: () => ['p', 0],
    },
    text: { group: 'inline' },
  },
  marks: {
    insertion: {
      attrs: { revisionId: { default: 0 }, author: { default: '' }, date: { default: null } },
      toDOM: () => ['ins', 0],
    },
    deletion: {
      attrs: { revisionId: { default: 0 }, author: { default: '' }, date: { default: null } },
      toDOM: () => ['del', 0],
    },
  },
});

function para(text: string, attrs: Record<string, unknown> = {}) {
  return schema.nodes.paragraph.create(attrs, text ? [schema.text(text)] : []);
}

function runCmd<T>(
  state: EditorState,
  cmd: (state: EditorState, dispatch?: (tr: Transaction) => void) => T
): { result: T; state: EditorState } {
  let next = state;
  const result = cmd(next, (tr) => {
    next = next.apply(tr);
  });
  return { result, state: next };
}

function stateWith(...paragraphs: ReturnType<typeof para>[]): EditorState {
  return EditorState.create({ doc: schema.nodes.doc.create({}, paragraphs) });
}

function attrOf(state: EditorState, index: number, key: string): unknown {
  return state.doc.maybeChild(index)?.attrs[key];
}

const marker = { revisionId: 2, author: 'Alice', date: '2024-01-02T03:04:05Z' };

describe('T32 numbering-change accept/reject', () => {
  test('accept clears the marker and keeps the numbering', () => {
    const state = stateWith(
      para('Item', {
        numPr: { numId: 1, ilvl: 0 },
        numPrIns: marker,
        listIsBullet: true,
      })
    );

    const { result, state: next } = runCmd(state, acceptChangeById(2));
    expect(result).toBe(true);
    expect(attrOf(next, 0, 'numPrIns')).toBeNull();
    expect(attrOf(next, 0, 'numPr')).toEqual({ numId: 1, ilvl: 0 });
    expect(attrOf(next, 0, 'listIsBullet')).toBe(true);
    // Idempotent: a second accept finds nothing.
    expect(runCmd(next, acceptChangeById(2)).result).toBe(false);
  });

  test('reject drops the inserted numbering when the paragraph carries no prior snapshot', () => {
    const state = stateWith(
      para('Item', {
        numPr: { numId: 1, ilvl: 0 },
        numPrIns: marker,
        listIsBullet: true,
        listNumFmt: 'decimal',
        listMarker: '1.',
      })
    );

    const { result, state: next } = runCmd(state, rejectChangeById(2));
    expect(result).toBe(true);
    expect(attrOf(next, 0, 'numPr')).toBeNull();
    expect(attrOf(next, 0, 'numPrIns')).toBeNull();
    // Derived marker hints go with the numbering, or a stale glyph would paint.
    expect(attrOf(next, 0, 'listIsBullet')).toBeNull();
    expect(attrOf(next, 0, 'listNumFmt')).toBeNull();
    expect(attrOf(next, 0, 'listMarker')).toBeNull();
  });

  test('reject restores the prior numbering from a sibling pPrChange snapshot', () => {
    const state = stateWith(
      para('Item', {
        numPr: { numId: 2, ilvl: 1 },
        numPrIns: marker,
        pPrChange: [
          {
            type: 'paragraphPropertyChange',
            info: { id: 1, author: 'Bob', date: '2024-01-01T00:00:00Z' },
            previousFormatting: { numPr: { numId: 5, ilvl: 0 } },
          },
        ],
      })
    );

    const { state: next } = runCmd(state, rejectChangeById(2));
    expect(attrOf(next, 0, 'numPr')).toEqual({ numId: 5, ilvl: 0 });
    expect(attrOf(next, 0, 'numPrIns')).toBeNull();
    // The unrelated pPrChange revision is untouched by a numbering reject.
    expect(attrOf(next, 0, 'pPrChange')).toHaveLength(1);
  });

  test('reject reverts to no numbering when the prior snapshot had none', () => {
    const state = stateWith(
      para('Item', {
        numPr: { numId: 2, ilvl: 0 },
        numPrIns: marker,
        pPrChange: [
          {
            type: 'paragraphPropertyChange',
            info: { id: 1, author: 'Bob', date: '2024-01-01T00:00:00Z' },
            previousFormatting: { alignment: 'left' },
          },
        ],
      })
    );

    const { state: next } = runCmd(state, rejectChangeById(2));
    expect(attrOf(next, 0, 'numPr')).toBeNull();
    expect(attrOf(next, 0, 'numPrIns')).toBeNull();
  });

  test('same-id numPrIns + pPrChange reject restores the prior numbering once', () => {
    // Word sometimes mints one id for the whole list-assignment edit. The
    // numbering resolve runs before the pPrChange loop so the prior snapshot
    // is still readable; the final numbering must be the prior, not dropped.
    const state = stateWith(
      para('Item', {
        numPr: { numId: 2, ilvl: 0 },
        numPrIns: { revisionId: 9, author: 'Alice', date: null },
        pPrChange: [
          {
            type: 'paragraphPropertyChange',
            info: { id: 9, author: 'Alice', date: undefined },
            previousFormatting: { numPr: { numId: 5, ilvl: 0 } },
            currentFormatting: { numPr: { numId: 2, ilvl: 0 } },
          },
        ],
      })
    );

    const { state: next } = runCmd(state, rejectChangeById(9));
    expect(attrOf(next, 0, 'numPr')).toEqual({ numId: 5, ilvl: 0 });
    expect(attrOf(next, 0, 'numPrIns')).toBeNull();
    expect(attrOf(next, 0, 'pPrChange')).toBeNull();
  });

  test('unknown id is a no-op', () => {
    const state = stateWith(para('Plain'));
    expect(runCmd(state, acceptChangeById(77)).result).toBe(false);
    expect(runCmd(state, rejectChangeById(77)).result).toBe(false);
  });

  test('acceptAll / rejectAll resolve the numbering revision', () => {
    const acceptState = stateWith(para('Item', { numPr: { numId: 1, ilvl: 0 }, numPrIns: marker }));
    const accepted = runCmd(acceptState, acceptAllChanges());
    expect(accepted.result).toBe(1);
    expect(attrOf(accepted.state, 0, 'numPrIns')).toBeNull();
    expect(attrOf(accepted.state, 0, 'numPr')).toEqual({ numId: 1, ilvl: 0 });

    const rejectState = stateWith(para('Item', { numPr: { numId: 1, ilvl: 0 }, numPrIns: marker }));
    const rejected = runCmd(rejectState, rejectAllChanges());
    expect(rejected.result).toBe(1);
    expect(attrOf(rejected.state, 0, 'numPrIns')).toBeNull();
    expect(attrOf(rejected.state, 0, 'numPr')).toBeNull();
  });

  test('range-scoped accept/reject reach the numbering revision', () => {
    const state = stateWith(
      para('Before'),
      para('Item', { numPr: { numId: 1, ilvl: 0 }, numPrIns: marker }),
      para('After')
    );
    const itemStart = state.doc.child(0).nodeSize;
    const itemEnd = itemStart + state.doc.child(1).nodeSize;

    const inRange = runCmd(state, acceptChangesInRange(itemStart, itemEnd));
    expect(inRange.result).toBe(1);
    expect(attrOf(inRange.state, 1, 'numPrIns')).toBeNull();
    expect(attrOf(inRange.state, 1, 'numPr')).toEqual({ numId: 1, ilvl: 0 });

    const outOfRange = runCmd(state, acceptChangesInRange(0, itemStart - 1));
    expect(outOfRange.result).toBe(0);
    expect(attrOf(outOfRange.state, 1, 'numPrIns')).toEqual(marker);

    const rejected = runCmd(state, rejectChangesInRange(itemStart, itemEnd));
    expect(rejected.result).toBe(1);
    expect(attrOf(rejected.state, 1, 'numPr')).toBeNull();
  });

  test('extractTrackedChanges surfaces a numberingChange entry', () => {
    const state = stateWith(para('Item', { numPr: { numId: 1, ilvl: 0 }, numPrIns: marker }));
    const { entries } = extractTrackedChanges(state);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: 'numberingChange',
      text: 'Item',
      author: 'Alice',
      date: '2024-01-02T03:04:05Z',
      revisionId: 2,
    });
  });
});
