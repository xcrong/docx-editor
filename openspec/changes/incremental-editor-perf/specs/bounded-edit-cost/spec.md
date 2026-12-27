# Spec Delta

## Purpose

Work performed per edit outside the paint path is bounded by the size of the edit rather than by the size of the document.

## ADDED Requirements

### Requirement: Transaction scans are scoped to the changed range

Plugin work triggered by a document-changing transaction that depends on paragraph identity or paragraph count SHALL be bounded by the transaction's changed range, not by the size of the document. Transactions that change the selection SHALL use position-based paragraph-index lookups (in both the selection tracker and the selection-state extractor) rather than walking the document.

#### Scenario: A single-character input does not touch every paragraph

- **WHEN** one character is typed into a document with thousands of paragraphs
- **THEN** paragraph-id allocation and paragraph counting visit only the paragraphs within the changed range

#### Scenario: Selection context comparison avoids serialization

- **WHEN** a transaction changes the selection
- **THEN** the selection context is compared field by field and the document model is not serialized

#### Scenario: Selection paragraph indices do not walk the document

- **WHEN** the selection moves in a document with thousands of paragraphs
- **THEN** the containing paragraph indices are found by position lookup and match the values the full-document walk produces (including at paragraph boundaries)

### Requirement: Paragraph-id uniqueness stays whole-document without walking it

Paragraph-id allocation SHALL keep every paragraph id unique across the whole document. A one-time uniqueness index built when the editor initializes (load) is permitted; each transaction SHALL update and query that index only for its changed range.

#### Scenario: Paste cannot introduce a duplicate paragraph id from outside the changed range

- **WHEN** a paragraph copied from elsewhere in the document (same persisted paragraph id) is pasted at the cursor
- **THEN** the pasted paragraph receives a fresh id and every existing paragraph keeps its id, with work bounded to the pasted range

#### Scenario: Undo restores paragraph-id uniqueness index

- **WHEN** the paste (or an edit that allocated ids) is undone and the document is edited again
- **THEN** paragraph ids remain unique and allocation stays scoped to the changed range

### Requirement: The document model is not rebuilt per keystroke

The Document model SHALL be materialized on demand or at most once per layout frame. The layout pass SHALL read package data (footnotes, endnotes, section settings, footnote columns, endnote number format) from a package source that is refreshed on document-level edits, rather than forcing a rebuild of body content.

#### Scenario: Several keystrokes in one frame rebuild at most once

- **WHEN** three characters are typed within one animation frame
- **THEN** the Document model is rebuilt at most once

#### Scenario: A selection change rebuilds nothing

- **WHEN** the selection moves without changing the document
- **THEN** the Document model is not rebuilt

#### Scenario: Readers see the current document

- **WHEN** a consumer asks for the document after an edit, before any frame has run
- **THEN** it receives the model reflecting that edit

#### Scenario: Page setup and footnote-property edits relayout

- **WHEN** a page margin, footnote column count or endnote number format is changed through a document-level control without dispatching a ProseMirror transaction
- **THEN** the next layout pass uses the new value and the pages match a fresh layout of the updated document

### Requirement: Document change detection does not serialize the model

Comparing two successive Document models to decide whether the document changed SHALL NOT serialize the model; it SHALL use a revision that advances when and only when the model changes. Every document mutation entry point (ProseMirror writeback, page setup, footnote/endnote properties, header/footer save, watermark, document load, undo/redo restore) SHALL advance the revision; re-materialising the same ProseMirror state on repeated reads MUST NOT advance it.

#### Scenario: No serialization during an edit

- **WHEN** the editor handles an edit and its history bookkeeping
- **THEN** the Document model is not passed through JSON serialization

#### Scenario: Unchanged pushes are ignored

- **WHEN** the same revision is pushed twice
- **THEN** the second push is ignored

#### Scenario: Repeated reads of an unchanged document keep the same revision

- **WHEN** `getDocument()` is called twice after one edit without another change
- **THEN** both results carry the same revision and no further history entry is pushed

#### Scenario: A changed model is detected

- **WHEN** the document is edited and the new model is pushed
- **THEN** the push is accepted because the revision advanced

#### Scenario: A document-level edit advances the revision

- **WHEN** a page margin or header is changed through a control that edits the Document without a ProseMirror transaction
- **THEN** the resulting Document carries an advanced revision and history accepts it

#### Scenario: Undo/redo of a document-level edit is detected

- **WHEN** a page-setup edit is undone or redone
- **THEN** the restored Document's revision differs from the state it replaced and the model is updated
