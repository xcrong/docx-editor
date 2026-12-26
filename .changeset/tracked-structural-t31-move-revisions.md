---
'@xcrong/docx-editor-core': minor
---

Move revisions now survive a save round-trip and can be accepted/rejected: the four move range markers (`w:moveFromRangeStart/End`, `w:moveToRangeStart/End`) are carried through the editor instead of being dropped, paragraph-mark move markers (`w:pPr/w:rPr/w:moveFrom`, `w:moveTo`) are parsed and serialized, and accept/reject resolves both with Word's semantics (accept keeps the moved-to content and removes the moved-from content; reject does the reverse) — Fixes #183.
