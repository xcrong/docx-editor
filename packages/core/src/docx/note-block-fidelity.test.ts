/**
 * Note body block-level fidelity (PR #646 F3 regression / issue #168)
 *
 * When #646 made footnote/endnote bodies editable, the parse→model→reserialize
 * path dropped block-level constructs the old verbatim copy preserved:
 *   - block-level w:sdt
 *   - block-level bookmarks (w:bookmarkStart / w:bookmarkEnd)
 *   - w:customXml
 *
 * #646 gated the model rewrite (a note carrying one of those fell back to a
 * verbatim copy of its original XML), which kept the constructs but froze the
 * note: edits to it were dropped on save.
 *
 * Follow-ups closed that gate by modeling the constructs instead:
 *   - block-level `w:sdt` → `BlockSdt`
 *   - note-level bookmarks and `w:customXml` → block markers riding the adjacent
 *     block (`leadingBlockMarkers`/`trailingBlockMarkers`), the same carrier the
 *     body uses, re-emitted in position by `wrapBlockMarkers`.
 *
 * So a note body now always serializes from the model: edits persist AND the
 * bookmark / customXml elements survive. The tests below pin both halves.
 */

import { describe, test, expect } from 'bun:test';
import type { BlockSdt, Paragraph } from '../types/document';
import { parseEndnotes, parseFootnotes } from './footnoteParser';
import { serializeEndnotes, serializeFootnotes } from './serializer/noteSerializer';

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/**
 * An endnote body that interleaves an ordinary paragraph with three
 * unmodeled block-level constructs: a bookmark pair, an sdt-wrapped
 * paragraph, and a customXml wrapper.
 */
function endnotesXmlWithUnmodeledBlocks(): string {
  return (
    `${XML_DECL}<w:endnotes ${NS}>` +
    `<w:endnote w:id="1">` +
    `<w:p><w:r><w:t>Plain text before.</w:t></w:r></w:p>` +
    `<w:bookmarkStart w:id="10" w:name="NoteBookmark"/>` +
    `<w:bookmarkEnd w:id="10"/>` +
    `<w:sdt><w:sdtPr><w:tag w:val="noteTag"/></w:sdtPr>` +
    `<w:sdtContent><w:p><w:r><w:t>Inside SDT.</w:t></w:r></w:p></w:sdtContent>` +
    `</w:sdt>` +
    `<w:customXml w:element="MyElement">` +
    `<w:p><w:r><w:t>Inside customXml.</w:t></w:r></w:p>` +
    `</w:customXml>` +
    `</w:endnote>` +
    `</w:endnotes>`
  );
}

function footnotesXmlWithUnmodeledBlocks(): string {
  return endnotesXmlWithUnmodeledBlocks()
    .replace(/w:endnotes/g, 'w:footnotes')
    .replace(/w:endnote /g, 'w:footnote ')
    .replace(/<\/w:endnote>/g, '</w:footnote>');
}

describe('note body block-level fidelity (#646 F3)', () => {
  test('endnote with bookmark + sdt + customXml round-trips losslessly', () => {
    const parsed = parseEndnotes(endnotesXmlWithUnmodeledBlocks());
    const note = parsed.getEndnote(1)!;
    expect(note).toBeDefined();

    const xml = serializeEndnotes([note]);

    // All three unmodeled constructs must survive the parse→serialize cycle.
    expect(xml).toContain('<w:bookmarkStart');
    expect(xml).toContain('w:name="NoteBookmark"');
    expect(xml).toContain('<w:bookmarkEnd');
    expect(xml).toContain('<w:sdt');
    expect(xml).toContain('w:val="noteTag"');
    expect(xml).toContain('Inside SDT.');
    expect(xml).toContain('<w:customXml');
    expect(xml).toContain('Inside customXml.');

    // And the ordinary paragraph survives too.
    expect(xml).toContain('Plain text before.');

    // Re-parse the serialized XML: the note is still recognized.
    const reparsed = parseEndnotes(xml);
    expect(reparsed.getEndnote(1)).toBeDefined();
  });

  test('footnote with bookmark + sdt + customXml round-trips losslessly', () => {
    const parsed = parseFootnotes(footnotesXmlWithUnmodeledBlocks());
    const note = parsed.getFootnote(1)!;
    expect(note).toBeDefined();

    const xml = serializeFootnotes([note]);

    expect(xml).toContain('<w:bookmarkStart');
    expect(xml).toContain('<w:bookmarkEnd');
    expect(xml).toContain('<w:sdt');
    expect(xml).toContain('Inside SDT.');
    expect(xml).toContain('<w:customXml');
    expect(xml).toContain('Inside customXml.');
  });

  test('an ordinary endnote (no unmodeled blocks) still serializes from the model', () => {
    const xml =
      `${XML_DECL}<w:endnotes ${NS}>` +
      `<w:endnote w:id="2"><w:p><w:r><w:t>Just text.</w:t></w:r></w:p></w:endnote>` +
      `</w:endnotes>`;
    const parsed = parseEndnotes(xml);
    const note = parsed.getEndnote(2)!;
    // No verbatim fallback should be engaged for a plain note.
    expect(note.verbatimXml).toBeUndefined();
    const out = serializeEndnotes([note]);
    expect(out).toContain('Just text.');
  });

  test('a bookmark-only endnote is modeled (not verbatim-gated) and the edit persists', () => {
    const xml =
      `${XML_DECL}<w:endnotes ${NS}>` +
      `<w:endnote w:id="4">` +
      `<w:p><w:r><w:t>Bookmarked note.</w:t></w:r></w:p>` +
      `<w:bookmarkStart w:id="20" w:name="OnlyBookmark"/>` +
      `<w:bookmarkEnd w:id="20"/>` +
      `</w:endnote>` +
      `</w:endnotes>`;
    const note = parseEndnotes(xml).getEndnote(4)!;

    // A note-level bookmark now has a carrier (block markers on the adjacent
    // block), so the note is no longer frozen to its original bytes (#168).
    expect(note.verbatimXml).toBeUndefined();
    const para = note.content.find((b) => b.type === 'paragraph') as Paragraph | undefined;
    expect(para?.trailingBlockMarkers?.map((m) => m.type)).toEqual([
      'bookmarkStart',
      'bookmarkEnd',
    ]);

    // Edit the marked paragraph — the edit must now persist...
    const run = para?.content.find((it) => it.type === 'run');
    const textItem =
      run && run.type === 'run' ? run.content.find((c) => c.type === 'text') : undefined;
    expect(textItem).toBeDefined();
    (textItem as { text: string }).text = 'Edited note.';

    const out = serializeEndnotes([note]);
    expect(out).toContain('Edited note.'); // edit survived (was discarded before #168)
    expect(out).not.toContain('Bookmarked note.'); // the old text was replaced
    // ...while the bookmark survives and stays after the paragraph it closed.
    expect(out).toContain('<w:bookmarkStart w:id="20" w:name="OnlyBookmark"/>');
    expect(out).toContain('<w:bookmarkEnd w:id="20"/>');
    expect(out.indexOf('Edited note.')).toBeLessThan(out.indexOf('<w:bookmarkStart'));

    // Still well-formed on reparse.
    expect(parseEndnotes(out).getEndnote(4)).toBeDefined();
  });

  test('a customXml-wrapped endnote applies the wrapper from the model (no verbatim)', () => {
    const xml =
      `${XML_DECL}<w:endnotes ${NS}>` +
      `<w:endnote w:id="5">` +
      `<w:p><w:r><w:t>Before wrapper.</w:t></w:r></w:p>` +
      `<w:customXml w:element="MyElement">` +
      `<w:p><w:r><w:t>Wrapped text.</w:t></w:r></w:p>` +
      `</w:customXml>` +
      `<w:p><w:r><w:t>After wrapper.</w:t></w:r></w:p>` +
      `</w:endnote>` +
      `</w:endnotes>`;
    const note = parseEndnotes(xml).getEndnote(5)!;

    // The wrapper is carried as open/close block markers around the wrapped
    // block, and its wrapped paragraph is a real model block.
    expect(note.verbatimXml).toBeUndefined();
    expect(note.content.map((b) => b.type)).toEqual(['paragraph', 'paragraph', 'paragraph']);
    const wrapped = note.content[1] as Paragraph;
    expect(wrapped.leadingBlockMarkers?.[0]).toEqual({
      type: 'customXmlStart',
      attributes: { 'w:element': 'MyElement' },
    });
    // The close tag rides the block that FOLLOWS the wrapped run as its leading
    // marker, so it re-emits right before `After wrapper`'s `w:p`.
    const after = note.content[2] as Paragraph;
    expect(after.leadingBlockMarkers?.[0]).toEqual({ type: 'customXmlEnd' });

    // Unedited round-trip reproduces the original nesting.
    const out = serializeEndnotes([note]);
    expect(out).toContain(
      '<w:customXml w:element="MyElement"><w:p><w:r><w:t>Wrapped text.</w:t></w:r></w:p></w:customXml>'
    );
    expect(out.indexOf('Before wrapper.')).toBeLessThan(out.indexOf('<w:customXml'));
    expect(out.indexOf('After wrapper.')).toBeGreaterThan(out.indexOf('</w:customXml>'));
    expect(parseEndnotes(out).getEndnote(5)).toBeDefined();
  });

  test('editing a note with both a bookmark and a customXml wrapper keeps both (#168)', () => {
    const xml = endnotesXmlWithUnmodeledBlocks();
    const note = parseEndnotes(xml).getEndnote(1)!;
    expect(note.verbatimXml).toBeUndefined();

    // Edit the plain leading paragraph (the one the bookmark follows).
    const para = note.content[0] as Paragraph;
    const run = para.content.find((it) => it.type === 'run');
    const textItem =
      run && run.type === 'run' ? run.content.find((c) => c.type === 'text') : undefined;
    expect(textItem).toBeDefined();
    (textItem as { text: string }).text = 'Edited before.';

    const out = serializeEndnotes([note]);
    // The edit persisted...
    expect(out).toContain('Edited before.');
    expect(out).not.toContain('Plain text before.');
    // ...and every exotic construct still came through the model.
    expect(out).toContain('<w:bookmarkStart w:id="10" w:name="NoteBookmark"/>');
    expect(out).toContain('<w:bookmarkEnd w:id="10"/>');
    expect(out).toContain('<w:sdt');
    expect(out).toContain('w:val="noteTag"');
    expect(out).toContain('<w:customXml w:element="MyElement">');
    expect(out).toContain('Inside customXml.');
    expect(out).toContain('</w:customXml>');
    // The constructs keep their original document order.
    expect(out.indexOf('Edited before.')).toBeLessThan(out.indexOf('<w:bookmarkStart'));
    expect(out.indexOf('Inside SDT.')).toBeLessThan(out.indexOf('<w:customXml'));
    expect(parseEndnotes(out).getEndnote(1)).toBeDefined();
  });

  test('editing a footnote with a bookmark + customXml keeps both (#168)', () => {
    const parsed = parseFootnotes(footnotesXmlWithUnmodeledBlocks());
    const note = parsed.getFootnote(1)!;
    expect(note.verbatimXml).toBeUndefined();

    const wrapped = note.content.find(
      (b): b is Paragraph =>
        b.type === 'paragraph' &&
        (b.leadingBlockMarkers ?? []).some((m) => m.type === 'customXmlStart')
    );
    expect(wrapped).toBeDefined();
    const run = wrapped!.content.find((it) => it.type === 'run');
    const textItem =
      run && run.type === 'run' ? run.content.find((c) => c.type === 'text') : undefined;
    expect(textItem).toBeDefined();
    (textItem as { text: string }).text = 'Edited inside customXml.';

    const out = serializeFootnotes([note]);
    expect(out).toContain('Edited inside customXml.'); // edit persisted
    expect(out).not.toContain('Inside customXml.');
    expect(out).toContain('<w:customXml w:element="MyElement">'); // wrapper survived
    expect(out).toContain('</w:customXml>');
    expect(out).toContain('w:name="NoteBookmark"');
    expect(parseFootnotes(out).getFootnote(1)).toBeDefined();
  });

  test('a caller-supplied verbatimXml is still honored (serializer escape hatch)', () => {
    // The parser no longer sets `verbatimXml`, but the field remains on the
    // model for a caller that needs the original bytes to win on save — the
    // serializer must keep honoring it.
    const verbatim = `<w:endnote w:id="9"><w:p><w:r><w:t>Original bytes.</w:t></w:r></w:p></w:endnote>`;
    const note = {
      type: 'endnote' as const,
      id: 9,
      noteType: 'normal' as const,
      content: [{ type: 'paragraph' as const, content: [] }],
      verbatimXml: verbatim,
    };
    const out = serializeEndnotes([note]);
    expect(out).toContain(verbatim);
  });

  test('an sdt-only endnote is modeled (not verbatim-gated) and stays editable', () => {
    const xml =
      `${XML_DECL}<w:endnotes ${NS}>` +
      `<w:endnote w:id="3">` +
      `<w:p><w:r><w:t>Before sdt.</w:t></w:r></w:p>` +
      `<w:sdt><w:sdtPr><w:tag w:val="onlyTag"/></w:sdtPr>` +
      `<w:sdtContent><w:p><w:r><w:t>Inside SDT.</w:t></w:r></w:p></w:sdtContent>` +
      `</w:sdt>` +
      `</w:endnote>` +
      `</w:endnotes>`;
    const note = parseEndnotes(xml).getEndnote(3)!;

    // A content control no longer forces the verbatim gate: the note is fully
    // modeled, so the sdt parses into a BlockSdt sibling of the paragraph.
    expect(note.verbatimXml).toBeUndefined();
    const sdt = note.content.find((b) => b.type === 'blockSdt') as BlockSdt | undefined;
    expect(sdt).toBeDefined();

    // Edit a modeled paragraph in place — the edit must persist (the point of
    // #646), and the content control must survive alongside it.
    const para = note.content.find((b) => b.type === 'paragraph') as Paragraph;
    const run = para.content.find((it) => it.type === 'run');
    const textItem =
      run && run.type === 'run' ? run.content.find((c) => c.type === 'text') : undefined;
    expect(textItem).toBeDefined();
    (textItem as { text: string }).text = 'After edit.';

    const out = serializeEndnotes([note]);
    expect(out).toContain('After edit.'); // edit survived (not frozen to verbatim)
    expect(out).not.toContain('Before sdt.'); // old text was actually replaced
    expect(out).toContain('<w:sdt'); // content control survived
    expect(out).toContain('w:val="onlyTag"');
    expect(out).toContain('Inside SDT.');

    // Still well-formed on reparse.
    expect(parseEndnotes(out).getEndnote(3)).toBeDefined();
  });
});
