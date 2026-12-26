import { describe, expect, test } from 'bun:test';
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import type { Transaction } from 'prosemirror-state';
import { acceptAllChanges, acceptChangeById, rejectAllChanges, rejectChangeById } from './comments';

// T31 (issue #183): accept/reject for move revisions.
//
// Word's semantics: accepting a move keeps the moved-to content and removes
// the moved-from content; rejecting does the reverse. Inline `w:moveFrom` /
// `w:moveTo` arrive as deletion/insertion marks flagged `isMovePair`, so the
// inline half already resolves correctly through the existing mark paths —
// these tests pin that. The paragraph-mark half (`w:pPr/w:rPr/w:moveFrom`,
// `w:moveTo`) is new: a moved-away pilcrow resolves like a deleted one
// (accept joins, reject clears) and a moved-to pilcrow like an inserted one
// (accept clears, reject joins).

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'inline*',
      attrs: {
        alignment: { default: null },
        styleId: { default: null },
        pPrIns: { default: null },
        pPrDel: { default: null },
        pPrMoveFrom: { default: null },
        pPrMoveTo: { default: null },
        pPrChange: { default: null },
        paraRPrChange: { default: null },
        defaultTextFormatting: { default: null },
        _sectionProperties: { default: null },
      },
      toDOM: () => ['p', 0],
    },
    text: { group: 'inline' },
  },
  marks: {
    insertion: {
      attrs: {
        revisionId: { default: 0 },
        author: { default: '' },
        date: { default: null },
        isMovePair: { default: false },
      },
      toDOM: () => ['ins', 0],
    },
    deletion: {
      attrs: {
        revisionId: { default: 0 },
        author: { default: '' },
        date: { default: null },
        isMovePair: { default: false },
      },
      toDOM: () => ['del', 0],
    },
  },
});

function moveRun(text: string, kind: 'insertion' | 'deletion', revisionId: number) {
  return schema.text(text, [
    schema.marks[kind].create({
      revisionId,
      author: 'Alice',
      date: '2024-01-02T03:04:05Z',
      isMovePair: true,
    }),
  ]);
}

function para(
  children: Array<ReturnType<typeof schema.text>>,
  attrs: Record<string, unknown> = {}
) {
  return schema.nodes.paragraph.create(attrs, children);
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

const stateOf = (paras: ReturnType<typeof para>[]) =>
  EditorState.create({ doc: schema.nodes.doc.create({}, paras) });

function textOf(state: EditorState): string[] {
  const out: string[] = [];
  state.doc.forEach((p) => out.push(p.textContent));
  return out;
}

describe('T31 move-revision accept/reject — inline move pair', () => {
  test('accepting the moveFrom side removes the moved-away content', () => {
    const state = stateOf([para([moveRun('Moved', 'deletion', 202), schema.text(' tail')])]);
    const { state: accepted } = runCmd(state, acceptChangeById(202));
    expect(textOf(accepted)).toEqual([' tail']);
  });

  test('rejecting the moveFrom side keeps the content and drops the wrapper', () => {
    const state = stateOf([para([moveRun('Moved', 'deletion', 202), schema.text(' tail')])]);
    const { state: rejected } = runCmd(state, rejectChangeById(202));
    expect(textOf(rejected)).toEqual(['Moved tail']);
    let stillMarked = false;
    rejected.doc.descendants((node) => {
      if (node.isText && node.marks.length > 0) stillMarked = true;
    });
    expect(stillMarked).toBe(false);
  });

  test('accepting the moveTo side keeps the moved-to content and drops the wrapper', () => {
    const state = stateOf([para([schema.text('Head '), moveRun('Moved', 'insertion', 204)])]);
    const { state: accepted } = runCmd(state, acceptChangeById(204));
    expect(textOf(accepted)).toEqual(['Head Moved']);
    let stillMarked = false;
    accepted.doc.descendants((node) => {
      if (node.isText && node.marks.length > 0) stillMarked = true;
    });
    expect(stillMarked).toBe(false);
  });

  test('rejecting the moveTo side removes the moved-to content', () => {
    const state = stateOf([para([schema.text('Head '), moveRun('Moved', 'insertion', 204)])]);
    const { state: rejected } = runCmd(state, rejectChangeById(204));
    expect(textOf(rejected)).toEqual(['Head ']);
  });

  test('a whole move resolves across both sides without touching unrelated text', () => {
    const state = stateOf([
      para([moveRun('Moved', 'deletion', 202), schema.text(' tail')]),
      para([schema.text('Head '), moveRun('Moved', 'insertion', 204)]),
    ]);
    const { state: accepted } = runCmd(state, acceptAllChanges());
    expect(textOf(accepted)).toEqual([' tail', 'Head Moved']);

    const { state: restored } = runCmd(state, rejectAllChanges());
    expect(textOf(restored)).toEqual(['Moved tail', 'Head ']);
  });
});

describe('T31 move-revision accept/reject — paragraph-mark move markers', () => {
  test('accept pPrMoveTo clears the marker and keeps the split', () => {
    const state = stateOf([
      para([schema.text('Hello')], {
        pPrMoveTo: { revisionId: 301, author: 'Alice', date: null },
      }),
      para([schema.text('World')]),
    ]);
    const { result, state: accepted } = runCmd(state, acceptChangeById(301));
    expect(result).toBe(true);
    expect(textOf(accepted)).toEqual(['Hello', 'World']);
    expect(accepted.doc.firstChild!.attrs.pPrMoveTo).toBeNull();
  });

  test('reject pPrMoveTo joins the paragraphs and inherits the second pPr', () => {
    const state = stateOf([
      para([schema.text('Hello')], {
        pPrMoveTo: { revisionId: 301, author: 'Alice', date: null },
      }),
      para([schema.text('World')], { alignment: 'center' }),
    ]);
    const { state: rejected } = runCmd(state, rejectChangeById(301));
    expect(textOf(rejected)).toEqual(['HelloWorld']);
    expect(rejected.doc.firstChild!.attrs.alignment).toBe('center');
    expect(rejected.doc.firstChild!.attrs.pPrMoveTo).toBeNull();
  });

  test('accept pPrMoveFrom joins the paragraphs and inherits the second pPr', () => {
    const state = stateOf([
      para([schema.text('Hello')], {
        pPrMoveFrom: { revisionId: 302, author: 'Alice', date: null },
      }),
      para([schema.text('World')], { alignment: 'right' }),
    ]);
    const { state: accepted } = runCmd(state, acceptChangeById(302));
    expect(textOf(accepted)).toEqual(['HelloWorld']);
    expect(accepted.doc.firstChild!.attrs.alignment).toBe('right');
    expect(accepted.doc.firstChild!.attrs.pPrMoveFrom).toBeNull();
  });

  test('reject pPrMoveFrom clears the marker and keeps the split', () => {
    const state = stateOf([
      para([schema.text('Hello')], {
        pPrMoveFrom: { revisionId: 302, author: 'Alice', date: null },
      }),
      para([schema.text('World')]),
    ]);
    const { state: rejected } = runCmd(state, rejectChangeById(302));
    expect(textOf(rejected)).toEqual(['Hello', 'World']);
    expect(rejected.doc.firstChild!.attrs.pPrMoveFrom).toBeNull();
  });

  test('reject pPrMoveTo on the last paragraph clears without joining', () => {
    const state = stateOf([
      para([schema.text('only')], {
        pPrMoveTo: { revisionId: 303, author: 'Alice', date: null },
      }),
    ]);
    const { result, state: rejected } = runCmd(state, rejectChangeById(303));
    expect(result).toBe(true);
    expect(textOf(rejected)).toEqual(['only']);
    expect(rejected.doc.firstChild!.attrs.pPrMoveTo).toBeNull();
  });

  test('acceptAllChanges resolves move paragraph marks and counts the triple once', () => {
    const state = stateOf([
      para([schema.text('Hello')], {
        pPrMoveTo: { revisionId: 304, author: 'Alice', date: '2024-01-02T03:04:05Z' },
      }),
      para([schema.text('World')]),
    ]);
    const { result, state: accepted } = runCmd(state, acceptAllChanges());
    expect(result).toBe(1);
    expect(textOf(accepted)).toEqual(['Hello', 'World']);
    expect(accepted.doc.firstChild!.attrs.pPrMoveTo).toBeNull();
  });

  test('rejectAllChanges clears the moved-away pilcrow without joining', () => {
    const state = stateOf([
      para([schema.text('Hello')], {
        pPrMoveFrom: { revisionId: 305, author: 'Alice', date: '2024-01-02T03:04:05Z' },
      }),
      para([schema.text('World')]),
    ]);
    const { state: rejected } = runCmd(state, rejectAllChanges());
    expect(textOf(rejected)).toEqual(['Hello', 'World']);
    expect(rejected.doc.firstChild!.attrs.pPrMoveFrom).toBeNull();
  });

  test('an already-resolved move id is a no-op', () => {
    const state = stateOf([para([schema.text('Hello')])]);
    const { result } = runCmd(state, acceptChangeById(999));
    expect(result).toBe(false);
  });
});
