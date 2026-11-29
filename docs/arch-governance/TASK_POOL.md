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

- [x] R5a/b/c 值循环已修 3 个（icons、Toolbar、measure）。剩余：
      (a) docx parsers 6 环 + serializer 4 环 —— 递归下降天然互递归，倾向按设计接受，
      需确认有无共享可抽取的 state/context；(b) renderPage 对 barrel 环 —— 修需动
      公表面或搬 1000 行核心函数，倾向接受 + 文档化 + no-new-cycles 门禁兜底。

- [ ] agents 双实现嫌疑：`packages/agents`（面板 chrome + 工具集，68 文件）vs
      `packages/core/src/agent/`（24 文件）。核查职责边界：是否同语义双实现，
      能否收敛（一方包另一方，或明确分层契约）。参见 docs/agents.md 的分层表。

- [ ] sidebar/cardUtils、resolveItemPositions React/Vue 分叉：语义同？框架必需？
- [ ] lib/utils、toolbarUtils React 全量 vs Vue 子集：划出 framework-agnostic 子集入 core
- [ ] DocxEditor.tsx 1968 行、Toolbar 1007 行：职责拆分（渲染/状态/副作用分离）
- [ ] measureParagraph 1054 行、renderTable 1053 行：纯函数抽取 + 单测锁定
- [ ] 66 处 console.\* 分类治理：parse warn/error 保留，explorer/perf log 限定测试/工具
- [ ] 循环依赖扫描（madge）+ 层间导入方向检查（core 禁止反向依赖 adapters）

## P2（待确认）

- [ ] [?] 薄 re-export 兼容层保留策略：adapter 内 re-export 文件何时可彻底删除？
      涉及外部深路径导入契约，需确认 semver 边界。
- [ ] [?] print popup 仍用 document.write：改 DOM-API 是否改变打印行为？需产品确认。
