---
'@xcrong/docx-editor-core': patch
---

Absolutely positioned VML images (`<v:shape style="position:absolute;...">`) now anchor instead of flowing inline: the VML offsets (`margin-left`/`margin-top`, `left`/`top`) and `mso-position-horizontal(-relative)` / `mso-position-vertical(-relative)` map onto the image's anchor position, and a negative `z-index` places the picture behind the text.
