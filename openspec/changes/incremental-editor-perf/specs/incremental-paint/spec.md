# Spec Delta

## Purpose

Painting an edit updates only the pages and fragments whose rendered output changed, while the painted DOM stays equivalent to a full render of the same document.

## ADDED Requirements

### Requirement: Incremental paint for every document size

A paint pass whose options match the previous pass SHALL be able to update incrementally regardless of document size, including documents below the virtualization threshold. Crossing the threshold in either direction (below to at/above, or the reverse) and rendering a newly grown page SHALL behave correctly: small documents render new pages eagerly (no observer-populated blank shell), and the threshold transition re-initialises shell/observer state (falling back to a full rebuild is acceptable).

#### Scenario: A small document updates incrementally

- **WHEN** a three-page document is edited and repainted
- **THEN** the pages container is not emptied, the page shells keep their DOM nodes, and the update reports itself as incremental

#### Scenario: A large document updates incrementally

- **WHEN** a document above the virtualization threshold is edited
- **THEN** only the rendered pages whose fragments changed are repainted

#### Scenario: A small document that grows a page renders the new page in full

- **WHEN** an edit turns a three-page document into a four-page document and it is repainted incrementally
- **THEN** page 4 is fully painted immediately (not left as an empty shell), and the resulting DOM equals a full render

#### Scenario: Crossing the virtualization threshold repaints correctly

- **WHEN** a document crosses from fewer than 8 pages to 8 or more pages (or the reverse) and is repainted
- **THEN** every page is painted correctly (either re-initialised incremental state or a full rebuild), and the resulting DOM equals a full render

### Requirement: Unchanged fragments keep their DOM, changed content repaints

A painted fragment SHALL keep its existing DOM element across repaints only when its source content, block identity, layout geometry, line or row range, borders, contextual-spacing suppression state, revision cues, comment resolution, content-control group membership and float-page context are all unchanged. A change that leaves geometry identical but changes painted content (for example replacing a word with another word of the same width on the same line) SHALL still repaint that fragment.

#### Scenario: Editing one paragraph leaves the others intact

- **WHEN** one paragraph of a three-page document is edited
- **THEN** every other paragraph fragment keeps the same DOM node and only the edited paragraph is rebuilt

#### Scenario: A same-geometry text edit repaints the edited paragraph

- **WHEN** a character in a paragraph is replaced by another character so that every line break, line count and height stays identical
- **THEN** the edited paragraph's DOM is rebuilt with the new text, and the rest of the page keeps its fragment DOM

#### Scenario: Toggling contextual spacing repaints the affected paragraphs

- **WHEN** a paragraph's contextual spacing makes the space before/after its neighbour change while geometry is recomputed
- **THEN** the affected fragments are repainted or reused according to the new layout, and the DOM equals a full render

### Requirement: Painted document positions follow the edit

After an incremental repaint, every painted document-position anchor in rendered body pages SHALL reflect post-edit positions, including the shift of all positions after the edit point. Anchors include `data-pm-start`, `data-pm-end`, table anchors (`data-table-pm-start`, cell anchors), floating-image anchors and inline content-control position data. All anchors SHALL be updated before the `painter:painted` event fires.

#### Scenario: Inserting at the start shifts every later anchor

- **WHEN** a character is inserted at the start of the document and the document is repainted incrementally
- **THEN** every anchor after the insertion point equals the position a full repaint would produce, and a position lookup resolves to the same element

#### Scenario: Several coalesced edits in one frame shift anchors by the total

- **WHEN** two characters are inserted at different positions before a single paint pass runs
- **THEN** anchors after both insertions reflect both shifts, and a click resolves to the position a full repaint would produce

#### Scenario: A header/footer anchor is not shifted by a body edit

- **WHEN** a character is inserted at the start of the body and the document is repainted incrementally
- **THEN** header/footer position anchors are unchanged (they match a fresh render of the header/footer ProseMirror document)

#### Scenario: A table's position anchors shift with an insert above

- **WHEN** content is inserted above a table and the table fragment is reused
- **THEN** the table's `data-pm-start`/`data-pm-end`, its cell anchors and `data-table-pm-start` on its resize handles equal a full render

#### Scenario: The endnote sheet reference positions are current

- **WHEN** content is inserted at the start of the body while endnotes exist and the document is repainted incrementally
- **THEN** the endnote sheet's `data-ref-pmpos` values equal a full render

### Requirement: Paint-affecting options always invalidate

Paint inputs whose change alters output SHALL invalidate every page whose output they change. Invalidation SHALL be complete for resolved comment ids, per-page footnote content, footnote and endnote content (including a same-length text rewrite and a number-format change), header and footer content (including a same-height text change), watermark, page borders, page columns, theme content, and read-only/interactive state.

#### Scenario: Resolving a comment repaints its page

- **WHEN** a comment is resolved
- **THEN** the page containing its highlight is repainted and the highlight is removed

#### Scenario: Header text of the same height repaints

- **WHEN** header text changes but the header's block count and height do not
- **THEN** the header is repainted on every rendered page

#### Scenario: Footnote text edit repaints

- **WHEN** the text of a footnote changes
- **THEN** the page holding the footnote area is repainted

#### Scenario: Endnote text of the same length repaints

- **WHEN** the text of an endnote is edited such that its length is unchanged
- **THEN** the endnote sheet repaints with the new text

#### Scenario: Watermark, page-border and column changes repaint

- **WHEN** the watermark, page borders or page columns change
- **THEN** every affected page is repainted and matches a full render

#### Scenario: Toggling read-only updates table handles

- **WHEN** the editor switches between read-only and editable while a table is painted
- **THEN** the table resize handles are removed (read-only) or present (editable), matching a full render

### Requirement: Header/footer-only changes keep body fragment DOM

A change to header/footer content SHALL repaint the header/footer regions of rendered pages without discarding unchanged body fragment DOM.

#### Scenario: A header edit keeps body fragments intact

- **WHEN** header content changes and the document is repainted
- **THEN** rendered body page frames and unchanged body fragments keep their DOM nodes, only the header regions are repainted, and the DOM equals a full render

### Requirement: Incremental paint equals a full render

After any sequence of edits and incremental repaints, the painted DOM SHALL be structurally equal to a fresh full render of the same document and options.

#### Scenario: DOM equality after a mix of edits

- **WHEN** a document is painted, then edited with text edits, a page-break change, a table edit and a revision toggle, each painted incrementally
- **THEN** a normalized snapshot of the pages container equals the snapshot from a container painted from scratch

### Requirement: Header and footer DOM is reused per page

Header and footer DOM SHALL be reused across pages and passes while its content is unchanged; a change in total page count SHALL update page-number fields in place rather than rebuild the rendered pages, including updating the `PAGE` field on pages whose content is otherwise unchanged when an insert renumbers pages. A header/footer change SHALL not discard unchanged body fragment DOM.

#### Scenario: Adding a page updates NUMPAGES in place

- **WHEN** an edit increases the page count
- **THEN** page-number fields (both `NUMPAGES` and `PAGE` where the page number changed) in the painted headers and footers show the new values and no already-rendered page is rebuilt from scratch

#### Scenario: Inserting content on page 1 renumbers PAGE fields on later pages

- **WHEN** an edit inserts content on page 1 so content moves to a new page and the total page count changes
- **THEN** every rendered page's `PAGE` field shows its new page number in place and the DOM equals a full render

### Requirement: Inert chrome is not painted in read-only mode

When the editor is read-only, a painted table fragment SHALL NOT create resize handles (column, row and edge handles).

#### Scenario: Read-only table has no handles

- **WHEN** a document containing tables is opened read-only
- **THEN** no table resize handles are present in the painted DOM
