# ADR-001：Framework-agnostic 逻辑归一到 core，适配器只留 thin re-export

状态：已接受（cardStyles 先例，fontPickerValue 沿用）
日期：2026-11-29

## 背景

React/Vue 适配器存在同语义双实现（fontPickerValue 逐字节相同、cn 同语义异实现、
cardStyles 曾分叉）。违反 Single Source of Truth 与 Canonical Implementation。

## 决策

1. 纯逻辑（不依赖 React/Vue 运行时）唯一实现放在 `packages/core/src/`。
2. 两适配器通过 thin re-export 兼容既有导入路径，不一次性改全部调用方。
3. re-export 文件注明 canonical 来源，保持可追溯。
4. 彻底删除旧文件仅在确认无外部深路径导入后进行（见 TASK_POOL P2）。
5. 新增归一必须带 canonical 单测（或复用既有同构单测迁移）。

## 后果

- 正：修改业务概念只改一处（Locality of Change）；双端行为不可能漂移。
- 负：多一层间接跳转；需维护 re-export 文件。
- 约束：core 禁止依赖 react/vue；barrel 导出即公表面，需跑 api:extract。

## Deletion Test

若删除 core 层，复杂性会扩散回两适配器（两份拷贝各自演化）—— 证明该层封装了
“跨框架一致性”这一真实复杂性，值得保留。反之纯转发层无此性质，不保留。
