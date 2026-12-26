---
'@xcrong/docx-editor-core': patch
---

Paragraph-mark revisions (`pPrDel` and friends) no longer force re-measure or go unpainted: the measurement cache key ignores paint-only revision state (a marker toggle now costs zero re-measures), and the incremental painter fingerprints revision cues so a deleted-paragraph marker paints its own page instead of being treated as unchanged.
