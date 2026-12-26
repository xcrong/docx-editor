---
'@xcrong/docx-editor-core': patch
---

Edits to footnote/endnote bodies that carry note-level bookmarks or `w:customXml` now persist on save — both constructs are carried through the model and re-emitted in position, instead of the note being written back verbatim. Fixes #168.
