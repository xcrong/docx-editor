---
'@xcrong/docx-editor-core': patch
---

Re-selecting an image's current wrap layout (including "In Line with Text" on an already-inline image) no longer dispatches a redundant transaction/undo step; inline ↔ anchor conversions and their attribute preservation are now covered by unit tests. Fixes #172.
