---
'@xcrong/docx-editor-core': patch
---

Anchor `topAndBottom` images pinned to the page/margin instead of laying them out in flow: the image reserves a full-width band at its resolved OOXML position (matching the existing page-pinned text box handling), so body text flows above and below it.
