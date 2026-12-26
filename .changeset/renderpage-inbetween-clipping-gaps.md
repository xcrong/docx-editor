---
'@xcrong/docx-editor-core': patch
---

Header/footer band clipping is now skipped for any out-of-flow object (floating tables, anchored images, page-anchored image runs), not just floating text boxes — a page-anchored object in a header/footer is no longer cut off at the band edge. Fixes #174
