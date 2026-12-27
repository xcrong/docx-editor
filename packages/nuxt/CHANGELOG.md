# @xcrong/nuxt-docx-editor

## 2.0.0

### Patch Changes

- Updated dependencies [5282e2e]
- Updated dependencies [0464a1c]
- Updated dependencies [2eb6bb0]
- Updated dependencies [d1b6b7a]
- Updated dependencies [15afb74]
- Updated dependencies [92b8ed0]
- Updated dependencies [52bbc3c]
- Updated dependencies [f91cdbd]
- Updated dependencies [e9abd61]
- Updated dependencies [86201f1]
- Updated dependencies [0310c20]
- Updated dependencies [2c91b11]
- Updated dependencies [f3a586f]
- Updated dependencies [43d24db]
- Updated dependencies [b9c01ac]
- Updated dependencies [3201d7e]
- Updated dependencies [9df319a]
- Updated dependencies [e7ab267]
- Updated dependencies [c1d0eb8]
- Updated dependencies [e3238e4]
- Updated dependencies [880ae02]
- Updated dependencies [a627ace]
- Updated dependencies [1e60aa2]
- Updated dependencies [b574dec]
- Updated dependencies [32c8642]
  - @xcrong/docx-editor-vue@2.0.0

## 1.10.3

### Patch Changes

- @xcrong/docx-editor-vue@1.10.3

## 1.10.2

### Patch Changes

- 7670214: Maintenance release. No public API changes.
  - Switch npm publishing from an `NPM_TOKEN` secret to **npm Trusted Publishing (OIDC)** — no long-lived token, packages are signed with provenance from GitHub Actions.
  - Add a `NOTICE` file crediting the upstream project (EigenPal Inc.) and documenting the fork; README links to it from a new License & Attribution section.

- Updated dependencies [7670214]
  - @xcrong/docx-editor-vue@1.10.2

## 1.10.1

### Patch Changes

- bf6f161: Republish all packages under the `@xcrong` npm scope (fork maintenance).

  The upstream `@eigenpal/*` packages are deprecated and the source repo was migrated away from the original maintainer, so this fork republishes under the `@xcrong` scope to keep a controlled, maintained release line. Package names change from `@eigenpal/*` to `@xcrong/*`; the public API is unchanged. Repository and homepage metadata now point at `github.com/xcrong/docx-editor`.

- Updated dependencies [bf6f161]
- Updated dependencies [f6ac7f4]
  - @xcrong/docx-editor-vue@1.10.1

## 1.10.0

### Patch Changes

- Updated dependencies [53ede3c]
  - @xcrong/docx-editor-vue@1.10.0

## 1.9.0

### Patch Changes

- @xcrong/docx-editor-vue@1.9.0

## 1.8.3

### Patch Changes

- @xcrong/docx-editor-vue@1.8.3

## 1.8.2

### Patch Changes

- Updated dependencies [9022b42]
- Updated dependencies [9622082]
- Updated dependencies [7811a73]
  - @xcrong/docx-editor-vue@1.8.2

## 1.8.1

### Patch Changes

- @xcrong/docx-editor-vue@1.8.1

## 1.8.0

### Patch Changes

- @xcrong/docx-editor-vue@1.8.0

## 1.7.0

### Patch Changes

- Updated dependencies [c0923f7]
- Updated dependencies [6be8146]
- Updated dependencies [769f1f5]
- Updated dependencies [36a7414]
- Updated dependencies [e740694]
- Updated dependencies [421faf1]
- Updated dependencies [edd0bc2]
- Updated dependencies [78af476]
- Updated dependencies [94b5816]
  - @xcrong/docx-editor-vue@1.7.0

## 1.6.2

### Patch Changes

- Updated dependencies [768b10e]
- Updated dependencies [0ac0a4f]
  - @xcrong/docx-editor-vue@1.6.2

## 1.6.1

### Patch Changes

- @xcrong/docx-editor-vue@1.6.1

## 1.6.0

### Patch Changes

- Updated dependencies [3a4a03f]
- Updated dependencies [bbda628]
- Updated dependencies [5509418]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
- Updated dependencies [b8011f8]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
- Updated dependencies [7fe09f0]
  - @xcrong/docx-editor-vue@1.6.0

## 1.5.0

### Patch Changes

- Updated dependencies [19a25eb]
- Updated dependencies [ab38192]
- Updated dependencies [37f79ad]
- Updated dependencies [5cdfa5c]
- Updated dependencies [5cdfa5c]
- Updated dependencies [d090d08]
  - @xcrong/docx-editor-vue@1.5.0

## 1.4.0

### Patch Changes

- Updated dependencies [1ab8b30]
- Updated dependencies [3d36236]
- Updated dependencies [92690d6]
  - @xcrong/docx-editor-vue@1.4.0

## 1.3.3

### Patch Changes

- Updated dependencies [bd704e2]
- Updated dependencies [bf42c14]
  - @xcrong/docx-editor-vue@1.3.3

## 1.3.2

### Patch Changes

- Updated dependencies [b05e9cf]
- Updated dependencies [1c254e8]
- Updated dependencies [6228132]
  - @xcrong/docx-editor-vue@1.3.2

## 1.3.1

### Patch Changes

- Updated dependencies [3fe9c57]
- Updated dependencies [d100115]
- Updated dependencies [66cf3a8]
  - @xcrong/docx-editor-vue@1.3.1

## 1.3.0

### Patch Changes

- Updated dependencies [928593b]
- Updated dependencies [6dc5b50]
- Updated dependencies [98ae3e5]
- Updated dependencies [9c8068f]
- Updated dependencies [cab7424]
- Updated dependencies [f3d6861]
- Updated dependencies [06aea12]
- Updated dependencies [127985a]
- Updated dependencies [0f3eb97]
  - @xcrong/docx-editor-vue@1.3.0

## 1.2.1

### Patch Changes

- @xcrong/docx-editor-vue@1.2.1

## 1.2.0

### Patch Changes

- Updated dependencies [362a65f]
- Updated dependencies [d791e05]
- Updated dependencies [a60ed77]
- Updated dependencies [a60ed77]
  - @xcrong/docx-editor-vue@1.2.0

## 1.1.0

### Minor Changes

- 42ea72d: Track structural edits as OOXML revisions in suggesting mode. Paragraph-break insert/delete, paragraph-property changes, and table row/cell insert/delete/merge are now recorded, round-tripped through DOCX, and shown in the tracked-changes sidebar (React and Vue, localized). Adds `acceptChangeById(id)` / `rejectChangeById(id)`, and `acceptAllChanges` / `rejectAllChanges` now resolve every revision type rather than inline marks only. Fixes #614.

### Patch Changes

- Updated dependencies [9d7138e]
- Updated dependencies [9d7138e]
- Updated dependencies [42ea72d]
  - @xcrong/docx-editor-vue@1.1.0

## 1.0.3

### Patch Changes

- Updated dependencies [6d56181]
  - @xcrong/docx-editor-vue@1.0.3

## 1.0.2

### Patch Changes

- ffba596: Add `@xcrong/nuxt-docx-editor`, a Nuxt 3 & 4 module that auto-imports an SSR-safe `<DocxEditor>` component wrapping the Vue adapter.
  - @xcrong/docx-editor-vue@1.0.2
