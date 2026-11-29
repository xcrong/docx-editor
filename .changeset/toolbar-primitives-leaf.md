---
'@xcrong/docx-editor-react': patch
---

Move toolbar primitives to a cycle-free leaf module; ToolbarReview imports it directly, breaking the Toolbar cycle with no public-surface change.
