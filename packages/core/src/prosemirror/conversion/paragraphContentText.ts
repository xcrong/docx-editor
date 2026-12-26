/**
 * Paragraph-content text length — the one length definition shared by the
 * inline-comment range walker (`fromProseDoc/paragraph.ts`) and the move-range
 * anchor channel (`./moveRangeAnchors.ts`).
 *
 * Both directions of the Document ↔ PM conversion must agree on how many
 * characters a content item contributes, otherwise an anchor offset computed
 * on the way in lands somewhere else on the way out.
 */

import type { ParagraphContent, Run } from '../../types/document';

export function runContentTextLength(run: Run): number {
  return run.content.reduce((sum, item) => {
    switch (item.type) {
      case 'text':
      case 'instrText':
        return sum + item.text.length;
      case 'symbol':
        return sum + item.char.length;
      case 'tab':
      case 'softHyphen':
      case 'noBreakHyphen':
        return sum + 1;
      default:
        return sum;
    }
  }, 0);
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
