---
'@xcrong/docx-editor-core': patch
---

Agent executor paragraph helpers now share the single top-level-only implementation in `agent/text-utils`, so command addressing and the exported agent API can no longer drift apart. Fixes #188.
