# 架构降熵治理 — 进度

> 目标：Single Source of Truth / Canonical Implementation / Deep Modules /
> 高内聚低耦合 / Locality of Change / Deletion over Accumulation /
> Enforceable Architecture。串行执行，每批独立 commit。

## 图例

- [x] 完成并验证 | [~] 进行中 | [ ] 待办 | [?] 待产品/架构确认

## Round 0 — 基线（2026-11-29）

- [x] 全库扫描：packages 1158 个源码文件，约 24.4 万 LOC
- [x] 确认结构：core 692 / react 198 / vue 185 / agents 68 / i18n 12
- [x] 确认已有规范：painter 为唯一可见渲染器、Engine 归一（issue #33）、
      UI token 单源（core/styles/editor.css）、i18n 以 en.json 为准、
      API Extractor + parity contract + adapter-css-thin 门禁
- [x] 建立本目录：PROGRESS / TASK_POOL / decisions/

## Round 1 — fontPickerValue 归一（进行中）

- [x] 调用方分析：仅 React FontPicker + Vue FontPicker + 各自同构单测
- [x] core 新建 canonical：packages/core/src/utils/fontPickerValue.ts
- [x] core barrel 导出 + adapters 改为 thin re-export
- [x] typecheck（core/react/vue 全绿）+ 单测（8 pass）+ api:extract（含新子路径快照）
- [x] core build 验证 dist 产物
- [ ] 独立 commit（待执行）

## Round 3 — 删除 Vue toolbarUtils 死垫片（进行中）

- 调用方分析：零导入（src/docs/examples 全仓无引用），仅 re-export core highlight 表
- 方向：直接删除文件，需方直引 core；Deletional Test 通过（删后复杂性消失）
- [x] vue typecheck 全绿， changeset 已建

## 度量

- Canonical 化：cardStyles（已有先例）→ fontPickerValue（本轮）
- 删除：0 文件（本轮保留 thin re-export 做兼容，后续待确认可删）
- 防回归：沿用现有 api:check + parity 门禁；本轮不新增门禁
