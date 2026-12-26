---
'@xcrong/docx-editor-core': patch
---

Header/footer band height, visual bounds and painter now share one out-of-flow predicate, so a floating table (`<w:tblpPr>`) no longer grows the band or pushes following content, and a `topAndBottom` header/footer text box counts toward the band it reserves.
