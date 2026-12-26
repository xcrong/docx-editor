---
'@xcrong/docx-editor-core': patch
---

Harden the agent table traversal helpers so a malformed DOCX table with missing rows/cells/content falls back to empty instead of throwing. Fixes #189
