---
'@xcrong/docx-editor-core': minor
---

Round-trip tracked list-assignment revisions (`<w:pPr><w:numPr><w:ins/>`) and accept/reject them from the tracked-changes sidebar and the agents reviewer: a tracked-inserted numbering renders as the accepted list, accept keeps the numbering, reject removes it (restoring a prior `w:pPrChange` numbering when the document carries one).
