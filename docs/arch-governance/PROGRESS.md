# 架构降熵治理 — 进度

> 目标：Single Source of Truth / Canonical Implementation / Deep Modules /
> 高内聚低耦合 / Locality of Change / Deletion over Accumulation /
> Enforceable Architecture。串行执行，每批独立 commit。

## 图例

- [x] 完成并验证 | [~] 进行中 | [ ] 待办 | [?] 待产品/架构确认

## Round 0 — 基线（2026-11-29）

- [x] 全库扫描：packages 1158 个源码文件，约 24.4 万 LOC
- [x] 确认结构：core 692 / react 198 / vue 185 / agents 68 / i18n 12
- [x] 确认已有规范：painter 为唯一可见渲染器、Engine 归一、UI token 单源、
      i18n 以 en.json 为准、API Extractor + parity contract + adapter-css-thin 门禁
- [x] 建立本目录：PROGRESS / TASK_POOL / decisions/

## Round 1 — fontPickerValue 归一（已完成，b9c01ac）

- [x] 调用方分析 → core 新建 canonical → barrel/tsup/package.json 三处注册
- [x] 两适配器改为 thin re-export；typecheck 三端绿 + 单测 8 pass + build + api 快照

## Round 2 — cn() 归一（已完成，3201d7e）

- [x] 调用方审计：Vue 零调用；React 约 30 处，仅字符串/false/undefined/cva 输出
- [x] core 建零依赖 canonical + 单测；两适配器 re-export；React 弃 clsx 依赖

## Round 3 — 删除 Vue toolbarUtils 死垫片（已完成，f91cdbd）

- [x] 全仓零导入，直接删除；vue typecheck 绿

## Round 4 — sink/噪声 triage（已完成，待提交）

- [x] R4 误报关闭（registry log 已有 debug 门控）
- [x] R5 转 P2：打印双路径归一需视觉验证，不做高风险小改
- [x] 粘贴 HTML 经 DOMPurify；其余 innerHTML 为静态串/清空，风险低

## Round 5 — 循环依赖治理（进行中）

- [x] 全库 import 图扫描：733 文件 / 2088 边；14 个 SCC，运行时值循环 6 个
- [x] 层向检查：core → adapter 零违规，458 条跨包边方向正确
- [x] 5a：Icons/contextMenuIcons 值循环 —— 抽取 SvgIcon 叶模块，单向化；react tsc 绿 + ui 单测 13 pass
- [x] 5b：Toolbar/ToolbarReview —— primitives 上提 ui/toolbarPrimitives，Toolbar re-export
      保持 './components/Toolbar' + ui.ts 路径不变；react tsc 绿 + 单测 73 pass +
      e2e toolbar-state 22 pass + api 无漂移
- [x] 5c：measure/floatingZones —— 纯函数 clampFloatingWrapMargins 归位 floatingZones，
      measureParagraph 只留 re-export；core tsc 绿 + measuring 单测 45 pass
- [x] 5d：剩余 3 循环定性为按设计接受（ADR-002）：parsers/serializer 是文法递归，
      renderPage 对是 barrel 环（修需动公表面或大搬迁）
- [x] 5e：新增 bun run check:no-cycles 门禁（allowlist 3 项），node 下验证通过

## Round 6 — 删除 RenderedDomContext 双垫片（已完成，2eb6bb0）

- 调用方分析：barrel + 3 内部调用方，全部可直指 core 深路径，公表面不变
- [x] barrel 改源 + 3 调用方改源 + 删 2 文件；react/vue tsc 绿 + 单测 108 pass + api 无漂移

## Round 7 — 同名文件对账收尾（已完成）

- renderAsync / template/index：证实框架专属（createRoot vs createApp），关闭
- plugin-api/types+index、DocxEditor/types：框架侧公开面，parity contract 覆盖，关闭
- 全量同名对账清单清零

## 收敛声明（2026-11-29）

- 自主可安全实施的高价值项已收敛。剩余全为待产品/架构确认（P2）：
  1. 打印双路径归一（需视觉验证）
  2. 薄 re-export 兼容层删除策略（semver 边界）
  3. 库日志政策（logger SSoT 是否建）
- 继续条件：P2 任一项获确认，或出现新的熵增（门禁会先拦住）。

## 度量

- Canonical 化：cardStyles（先例）→ fontPickerValue → cn()
- 删除：Vue toolbarUtils 垫片 1 文件；React clsx 依赖 1 个
- 删除：Vue toolbarUtils、RenderedDomContext 双垫片（3 文件）；React clsx 依赖
- 防回归：沿用 api:check + parity 门禁；新增 check:no-cycles（allowlist 3 项）
