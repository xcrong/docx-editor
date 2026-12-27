# Spec Delta

## Purpose

The layout pipeline reuses conversion, measurement and pagination work across edits so that a keystroke costs work proportional to the edit rather than to the size of the document. Any reused result must be indistinguishable from a full recomputation, including every painted ProseMirror position anchor and list numbering.

## ADDED Requirements

### Requirement: Stable block identity

Every flow block emitted by document conversion SHALL carry an identity that is unique within a pass and unchanged across passes for a block whose source content is unchanged. The identity MUST NOT be derived from a counter that advances on every conversion. The identity of a block-level content control (SDT) group MUST likewise be stable across edits and MUST NOT be derived from a ProseMirror position.

#### Scenario: Unchanged block keeps its identity after an unrelated edit

- **WHEN** a paragraph is inserted at the start of the document and the document is converted again
- **THEN** every pre-existing block has the same identity it had before, and the inserted block has a distinct identity

#### Scenario: Edited paragraph keeps its identity

- **WHEN** the text of a paragraph is edited
- **THEN** that paragraph's block identity is unchanged

#### Scenario: Identities are unique for nested and non-paragraph blocks

- **WHEN** a document contains tables, nested tables, text boxes and block-level content controls
- **THEN** every emitted block has a distinct identity and every painted fragment resolves to its block through that identity

#### Scenario: Duplicate paragraph ids still yield distinct identities

- **WHEN** a pasted or malformed document contains two paragraphs with the same persisted paragraph id in one scope
- **THEN** their block identities are distinct within the pass, and each keeps its identity across unrelated edits

#### Scenario: Content without persisted paragraph ids still gets identities

- **WHEN** header, footer, footnote or endnote content is converted from a freshly built document
- **THEN** every block still receives a deterministic identity that is unique within its scope

#### Scenario: Content control group identity survives an insert above it

- **WHEN** a paragraph is inserted before a block-level content control and the document is converted again
- **THEN** the content control's group identity is unchanged and its painted boundary matches the same group on the next paint

#### Scenario: Painted DOM exposes the stable identity

- **WHEN** a page containing a table and a paragraph is painted
- **THEN** each painted fragment carries its block identity on `data-block-id` (the painted DOM contract), and the identity is the same string the block carries

### Requirement: Reused conversion rebases every position anchor

When a block is reused without being re-converted, its ProseMirror positions SHALL be shifted to their post-edit values at every nesting level the block contains: the block itself, every run inside it, blocks inside table cells, blocks inside text boxes, and inline content-control widget positions. Positions carried by table cells and rows, floating-image anchors and `data-ref-pmpos` on the endnote sheet SHALL likewise reflect post-edit positions.

#### Scenario: Inserting above a reused paragraph shifts its run anchors

- **WHEN** a character is inserted in paragraph 1 and the reused paragraph below keeps its converted runs
- **THEN** every span in that paragraph carries `data-pm-start`/`data-pm-end` equal to what a full conversion would produce (shifted by the inserted length)

#### Scenario: Inserting above a reused table shifts cell paragraph anchors

- **WHEN** content is inserted above a table whose block is reused
- **THEN** the table's own position attributes and the position attributes on its cell paragraphs equal the values from a full conversion

#### Scenario: Undoing the insert restores the original anchors

- **WHEN** the insert is undone and the document is converted again
- **THEN** the painted anchors equal the pre-edit values

### Requirement: Measurement reuse keyed by identity, width and spacing state

A block whose source content, width, effective floating exclusion and contextual-spacing suppression state are unchanged SHALL reuse its previous measurement instead of being measured again. A cached measurement SHALL be reusable at more than one width and under more than one suppression state without one entry evicting another.

#### Scenario: Unchanged paragraphs are not re-measured

- **WHEN** one paragraph of a multi-paragraph document is edited
- **THEN** only that paragraph is measured again and every other paragraph reuses its previous measurement

#### Scenario: Two widths do not evict each other

- **WHEN** the same paragraph is measured at body width, then at a narrower cell width, then at body width again
- **THEN** the third measurement is a reuse and only two measurements were performed

#### Scenario: A contextual-spacing neighbour change re-measures the suppressed paragraph

- **WHEN** a paragraph's neighbour is edited so that spacing before or after it becomes suppressed or unsuppressed while the paragraph itself is untouched
- **THEN** that paragraph is measured again (or its suppressed measurement is reused only when the suppression state matches) and the resulting layout equals a full recomputation

### Requirement: Measurement key covers every measurement-affecting input

Two paragraphs that differ only in an input that affects line breaking or line height SHALL NOT share a cached measurement. The inputs include letter spacing, tab stops, list-marker text and font, the document default tab stop, vertical alignment (superscript/subscript/baseline position), character scaling, all-caps, small caps and hidden text.

#### Scenario: Letter spacing distinguishes measurements

- **WHEN** two otherwise identical paragraphs differ only in letter spacing
- **THEN** they receive different measurements and neither reuses the other's

#### Scenario: Tab stops distinguish measurements

- **WHEN** a paragraph gains an explicit tab stop
- **THEN** its measurement is recomputed rather than reused

#### Scenario: List-marker width distinguishes measurements

- **WHEN** two otherwise identical inline-marker list paragraphs (no hanging indent) differ only in the marker text or marker font
- **THEN** their measurements differ

#### Scenario: Vertical alignment and character scaling distinguish measurements

- **WHEN** two otherwise identical paragraphs differ only in superscript/subscript baseline position or in horizontal character scaling
- **THEN** they do not share a cached measurement

#### Scenario: Caps and hidden text distinguish measurements

- **WHEN** two otherwise identical paragraphs differ only in all-caps, small-caps or hidden text
- **THEN** they do not share a cached measurement

#### Scenario: Default tab stop distinguishes measurements

- **WHEN** the document default tab stop changes and a paragraph containing tab runs is measured
- **THEN** it does not reuse a measurement taken under the previous default tab stop

### Requirement: Floating exclusion zones expire

After the flow position passes a floating object's bottom edge, following blocks SHALL be measured as float-free and SHALL be eligible for the same reuse as blocks in a document with no floating objects. A document containing a floating object MUST NOT force every block to be re-measured once a block lies entirely below the float.

#### Scenario: Paragraphs below a float measure identically to a float-free document

- **WHEN** a document has a floating image near the top and paragraphs below its bottom edge
- **THEN** those paragraphs produce the same measurements as the same paragraphs in a document with no floating image, and their measurements are reused across edits

#### Scenario: Editing a paragraph below a float does not re-measure other blocks below the float

- **WHEN** a paragraph below a floating image is edited
- **THEN** other paragraphs below the float keep their cached measurements; only blocks whose zones are active (overlapping the float) are measured fresh

### Requirement: Numbering is preserved by conversion reuse

Conversion reuse SHALL NOT change list numbering. Reusing a converted list paragraph SHALL replay its side effects on the list counters (including first-use numbering overrides) and recompute its marker so the marker text, its measured width and the painted marker equal a full conversion.

#### Scenario: Inserting a list item renumbers every following item

- **WHEN** a list item is inserted in the middle of a list and the document is converted with reuse
- **THEN** every following item's marker text, paragraph `data-block-id` and painted marker equal a full conversion (the following items' numbering advances by one)

#### Scenario: Removing a list item renumbers every following item

- **WHEN** a list item is deleted and the document is converted with reuse
- **THEN** the following items' markers and measured marker widths equal a full conversion

### Requirement: Footnote work is reused when footnote inputs are unchanged

Footnote and endnote content conversion SHALL be reused when the ordered footnote-reference sequence, the content of every referenced note, column geometry, styles/theme identity, default tab stop, and the display number format are unchanged. The key MUST NOT include the reference's absolute ProseMirror position, so typing before a reference does not invalidate the memo.

#### Scenario: Body edit does not redo footnote conversion

- **WHEN** body text is edited without adding, removing or moving a footnote reference in the ordered sequence and without changing any footnote's content
- **THEN** footnote content is not re-converted and the footnote layout converges in at most two pagination passes

#### Scenario: Typing before a footnote reference keeps footnote content

- **WHEN** a character is typed before a footnote reference so its absolute position shifts but the reference sequence and content are unchanged
- **THEN** footnote content is reused and the layout equals a full computation

#### Scenario: Adding a footnote reference rebuilds footnote content

- **WHEN** a footnote reference is inserted
- **THEN** footnote content is re-converted and the resulting pages match a full layout

#### Scenario: Editing a footnote body rebuilds only that note

- **WHEN** the text of one footnote body is edited
- **THEN** that footnote's content is re-converted and the pagination (including any reservation change) equals a full layout

#### Scenario: Changing the footnote number format rebuilds footnote markers

- **WHEN** the footnote number format is changed from the section properties
- **THEN** footnote content is re-converted and the painted note markers match a full layout

#### Scenario: Endnote content and number format are memoised symmetrically

- **WHEN** an endnote reference is added or the endnote number format changes
- **THEN** endnote content is re-converted and the endnote sheet matches a full layout

### Requirement: Footnote stabilization is seeded, never skipped

The footnote stabilization loop SHALL NOT be skipped when footnote inputs are unchanged. It SHALL be seeded from the previous converged reservations and always run a convergence check, converging in at most two pagination passes when the previous reservations remain valid.

#### Scenario: A body edit that changes page breaks still re-checks reservations

- **WHEN** body text grows or shrinks so that a footnote reference moves to another page while the notes' content and sequence are unchanged
- **THEN** the stabilization loop re-checks and updates the per-page footnote reservations so the result equals an unseeded full layout

### Requirement: Pagination results are reused for unchanged input

Pages and fragments identical to the previous pass SHALL be reused rather than rebuilt, and any reuse SHALL produce pages and fragments identical to a full recomputation from the same blocks and measurements. Reused page and fragment objects SHALL NOT be mutated in place across passes (a later stage such as footnote reservation or margin extension MUST copy before writing) so layouts held by adapters are not corrupted.

#### Scenario: Incremental result equals a full pass

- **WHEN** a document is edited and laid out using reuse
- **THEN** the resulting pages and fragments are identical to laying the same document out from scratch

#### Scenario: Unchanged pages keep their objects

- **WHEN** an edit changes content on one page only
- **THEN** pages whose fragments are unchanged are returned as the same objects as in the previous pass

#### Scenario: Reused pages are not mutated by later layout stages

- **WHEN** footnote reservations or header/footer margin extension change a value on a page or section-break block
- **THEN** an object previously returned by the pipeline is not modified in place; the previously returned layout equals what a fresh full layout would have returned
