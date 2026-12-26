---
'@xcrong/docx-editor-core': patch
---

TIFF images in a DOCX are now transcoded to PNG at parse time so baseline TIFFs render in browsers without a host `mediaResolver`; unsupported TIFF variants keep the previous behaviour. Fixes #181
