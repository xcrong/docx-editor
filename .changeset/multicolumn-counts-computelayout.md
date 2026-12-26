---
'@xcrong/docx-editor-core': patch
---

Paragraph fragments in a multi-column section now take the column width instead of the section's full content width, so centered/right-aligned/justified text and caret/selection rects stay inside their column. Fixes #173.
