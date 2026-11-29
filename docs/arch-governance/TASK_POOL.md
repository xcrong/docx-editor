# 优化任务池

按“总复杂度最低”排序。P0 = 高价值低风险，可直接做；P1 = 需调用方分析；
P2 = 需产品/架构确认。

## P0（下一批候选）

- [ ] R2：`cn()` 归一 — React 用 clsx、Vue 手写 inline，两套同语义实现。
      方向：core 建零依赖 canonical，两适配器 re-export，React 弃 clsx 依赖。
      需先审计全部 cn 调用点是否超出 Vue 最小实现的子集。
- [ ] R3：`toolbarUtils.ts` Vue 垫片 — Vue 侧仅 re-export highlight 表。
      方向：调用方直引 core，删除垫片文件。需确认无外部深路径导入。
- [ ] R4：`registry.ts:120 console.log` 噪声 — 插件注册 log 应走诊断开关或删除。
- [ ] R5：`useFileIO.ts document.write` 已知 sink（CLAUDE.md 点名）— 走 print.ts DOM-API 路径。

## P1（需分析）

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
