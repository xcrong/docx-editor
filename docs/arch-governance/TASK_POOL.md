# 优化任务池

按“总复杂度最低”排序。P0 = 高价值低风险，可直接做；P1 = 需调用方分析；
P2 = 需产品/架构确认。

## P0（下一批候选）

- [x] R2：`cn()` 归一 —— 已完成（3201d7e），core 零依赖 canonical + React 弃 clsx。
- [x] R3：`toolbarUtils.ts` Vue 垫片 —— 已删除（f91cdbd），全仓零导入。
- [x] R4：`registry.ts:120 console.log` —— 误报，已有 `options?.debug` 门控，无需改动。
- [ ] [?] R5：打印双路径归一 — `useFileIO.handleDirectPrint`（live DOM clone +
      document.write 静态骨架，零插值）vs core `openPrintWindow`（DOM-API，HTML 串输入）。
      全量迁移需打印视觉验证，列为 P2 待确认；静态串无注入面，不做高风险小改。

## P1（需分析）

- [x] R5 值循环治理完成：修 3 个（icons、Toolbar、measure），余 3 个按设计接受
      （见 ADR-002）；门禁 scripts/check-no-cycles.mjs 已落地。

- [x] agents 双实现嫌疑 —— 已查：分层清晰（tools→bridge→editorRef→core PM ops），
      无复实现。core/agent 为无头 Document API，agents 为编辑器桥 + 工具 schema + UI。关闭。

- [x] sidebar/cardUtils、resolveItemPositions —— 已查：两侧均为 core 泛型实例化 +
      框架专属样式 helpers，无语义分叉，关闭。
- [x] lib/utils（cn 归一完成）、toolbarUtils（highlight 子集早已在 core；剩余三函数
      为 Toolbar 本地类型 glue，Vue 无孪生，属适配器本地逻辑），关闭。
- [x] 大文件已定性，均为内聚单元不拆：DocxEditor.tsx 是组合根（68 hook 调用 +
      11 子组件，逻辑全在 hooks/）；Toolbar 是扁平声明式分组（10 组共享
      SelectionFormatting，抽组只会prop-drilling）；measureParagraph/renderTable
      是单职责算法单元且有单测锁定。拆=无价值搬迁，关闭。
- [ ] 循环依赖扫描 —— 已完成（自研脚本，madge 未引入）：core→adapter 零违规，门禁已落地

## P2（待确认）

- [ ] [?] 薄 re-export 兼容层保留策略：adapter 内 re-export 文件何时可彻底删除？
      涉及外部深路径导入契约，需确认 semver 边界。
- [ ] [?] print popup 仍用 document.write：改 DOM-API 是否改变打印行为？需产品确认。
- [ ] [?] 库日志政策：66 处 console.\* 以 parse warn/error 诊断为主，禁 console 会
      误伤；是否建 core logger SSoT 并迁移，需产品确认（无生产噪声投诉前不做）。
