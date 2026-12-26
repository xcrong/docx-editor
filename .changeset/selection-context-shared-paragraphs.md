---
'@xcrong/docx-editor-core': patch
---

`buildSelectionContext` / `buildExtendedSelectionContext` / `getSelectionFormattingSummary` now address paragraphs through the same flattened, table-aware document-order list as `buildSelectionContextFromContext`, so a selection can point at table-cell paragraphs (nested tables included) and `inTable` reports whether the range covers table text.
