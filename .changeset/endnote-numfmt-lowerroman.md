---
'@xcrong/docx-editor-core': patch
---

Endnote numbering now honors the section's `w:endnotePr w:numFmt` and defaults to `lowerRoman` when it is absent, matching Word; footnote numbering stays decimal. Fixes #171.
