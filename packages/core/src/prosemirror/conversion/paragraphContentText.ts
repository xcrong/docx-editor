/**
 * Paragraph-content text length — the one length definition shared by the
 * inline-comment range walker (`fromProseDoc/paragraph.ts`) and the zero-width
 * anchor channel (`./rangeAnchorChannel.ts`).
 *
 * Both directions of the Document ↔ PM conversion must agree on how many
 * characters a content item contributes, otherwise an anchor offset computed
 * on the way in lands somewhere else on the way out. {@link splitRunAtTextOffset}
 * exists for the same reason: an anchor that falls inside a run has to cut that
 * run at exactly the offset the other direction measured.
 */

import type { ParagraphContent, Run, RunContent, TextContent } from '../../types/document';

/** Text length one run-content item contributes to {@link runContentTextLength}. */
export function runContentItemTextLength(item: RunContent): number {
  switch (item.type) {
    case 'text':
    case 'instrText':
      return item.text.length;
    case 'symbol':
      return item.char.length;
    case 'tab':
    case 'softHyphen':
    case 'noBreakHyphen':
      return 1;
    default:
      return 0;
  }
}

export function runContentTextLength(run: Run): number {
  return run.content.reduce((sum, item) => sum + runContentItemTextLength(item), 0);
}

/** A `w:t` text node sliced to `[from, to)`, preserving boundary whitespace. */
function sliceRunText(item: TextContent, from: number, to?: number): TextContent {
  const text = item.text.slice(from, to);
  const next: TextContent = { type: 'text', text };
  if (item.preserveSpace || /^\s|\s$/.test(text)) next.preserveSpace = true;
  return next;
}

/**
 * Split a run at text offset `offset` (measured with
 * {@link runContentTextLength}) into `[left, right]`. Text and instruction-text
 * items are sliced; zero-length items (drawings, field chars, non-`w:t` breaks)
 * land on the side their position falls on. Callers guarantee
 * `0 < offset < runContentTextLength(run)`.
 */
export function splitRunAtTextOffset(run: Run, offset: number): [Run, Run] {
  const left: RunContent[] = [];
  const right: RunContent[] = [];
  let count = 0;
  for (const item of run.content) {
    const len = runContentItemTextLength(item);
    if (len === 0) {
      (count >= offset ? right : left).push(item);
      continue;
    }
    if (count >= offset) {
      right.push(item);
      count += len;
      continue;
    }
    if (count + len <= offset) {
      left.push(item);
      count += len;
      continue;
    }
    // The item straddles the cut: only `text`/`instrText` carry a string.
    const k = offset - count;
    if (item.type === 'text') {
      left.push(sliceRunText(item, 0, k));
      right.push(sliceRunText(item, k));
    } else if (item.type === 'instrText') {
      left.push({ type: 'instrText', text: item.text.slice(0, k) });
      right.push({ type: 'instrText', text: item.text.slice(k) });
    } else {
      // A `symbol` whose `char` is multi-character: keep it whole, before the cut.
      left.push(item);
    }
    count += len;
  }
  return [
    { ...run, content: left },
    { ...run, content: right },
  ];
}

export function paragraphContentTextLength(content: ParagraphContent): number {
  switch (content.type) {
    case 'run':
      return runContentTextLength(content);
    case 'hyperlink':
      return paragraphContentItemsTextLength(content.children);
    case 'simpleField':
      return paragraphContentItemsTextLength(content.content);
    case 'complexField':
      return paragraphContentItemsTextLength(content.fieldResult);
    case 'inlineSdt':
      return paragraphContentItemsTextLength(content.content);
    case 'insertion':
    case 'deletion':
    case 'moveFrom':
    case 'moveTo':
      return paragraphContentItemsTextLength(content.content);
    case 'mathEquation':
      return content.plainText?.length ?? 0;
    default:
      return 0;
  }
}

export function paragraphContentItemsTextLength(content: readonly ParagraphContent[]): number {
  return content.reduce((sum, item) => sum + paragraphContentTextLength(item), 0);
}
