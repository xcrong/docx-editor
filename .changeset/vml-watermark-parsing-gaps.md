---
'@xcrong/docx-editor-core': patch
---

Watermarks keep their real transparency and washout: `v:fill` opacity is now read as a VML fraction (`.5`, `50%`, `32768f`), and `v:imagedata` gain/blacklevel are read under either namespace prefix. Fixes #176.
