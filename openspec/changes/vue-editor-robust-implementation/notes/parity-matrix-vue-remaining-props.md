# Parity matrix update — remaining Vue props (consolidated)

One consolidated change covering the last 15 deferred-in-Vue props, replacing the
per-PR notes (`parity-matrix-246 … 261`) of the branches merged into it:

| Prop                       | Issue | Notes                                                      |
| -------------------------- | ----- | ---------------------------------------------------------- |
| `onSave`                   | #200  | Fires with the `.docx` bytes on Save download + `save()`   |
| `onCopy`                   | #195  | Container `copy` events + the image copy branch            |
| `onCut`                    | #196  | Container `cut` events + the image cut branch              |
| `onPaste`                  | #198  | Container `paste` events + the context-menu paste branches |
| `loadingIndicator`         | #193  | Render-fn / VNode slot for the parse phase                 |
| `placeholder`              | #201  | Empty-state slot + default empty state                     |
| `printOptions`             | #205  | Declared for surface parity with React                     |
| `pluginRenderedDomContext` | #203  | Sidebar anchor fallback stage in `UnifiedSidebar`          |
| `pluginOverlays`           | #202  | Absolutely-positioned passive overlay slot over the pages  |
| `pluginSidebarItems`       | #204  | Host-contributed rail cards through the collision pass     |
| `externalContent`          | #192  | Treat `document` as a schema seed; skip the buffer load    |
| `showMarginGuides`         | #207  | Declared for surface parity (no-op in both adapters today) |
| `comments`                 | #191  | Controlled comment threads (`useControllableComments`)     |
| `marginGuideColor`         | #194  | Declared for surface parity (no-op in both adapters today) |
| `agentPanel`               | #190  | Agent panel mount + toolbar toggle (agents package chrome) |

Props matrix state after this change: `scripts/parity/parity.contract.json`
`props.deferredInVue` is empty — every React `DocxEditorProps` member is paired.
`scripts/check-editor-contract.mjs`'s `REACT_PROPS_NOT_YET_IN_VUE` allowlist is
empty for the same reason.

Touches the Vue component surface (`packages/vue/src/components/DocxEditor.vue`,
`Toolbar.vue`, `UnifiedSidebar.vue`) — records this parity change in the matrix
notes so the parity-matrix gate stays honest.
