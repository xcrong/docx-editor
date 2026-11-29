# ADR-002：剩余运行时循环按设计接受 + no-new-cycles 门禁

状态：已接受
日期：2026-11-29

## 背景

Round 5 全库 import 图扫描（733 文件 / 2088 边）发现 14 个 SCC，
其中运行时值循环 6 个。已修 3 个（icons、Toolbar、measure）。
剩余 3 个修不动而不引入更大复杂性：

1. docx parsers 6 环（paragraph/table/blockContent/headerFooter/section/footnote）
   —— OOXML 天然递归（表格含段落，段落跑含文本框再含块），互递归是文法本身的形状。
   用依赖倒置（回调注入）拆开会让所有调用点变复杂，违反总复杂度最低。
2. serializer 4 环 —— 同上，序列化与解析对称递归。
3. renderPage 对 virtualization —— barrel 重导出环。修它要么动深子路径公表面
   （layout-painter/renderPage 去掉 renderPages 重导出，破坏性变更），
   要么搬 1000 行核心渲染函数（纯搬运零收益）。

## 决策

1. 上述 3 个 SCC 按设计接受，记入 scripts/no-cycles-allowlist.json。
2. 新增 bun run check:no-cycles：值循环 SCC 与 allowlist 比对，新增即失败。
3. 白名单变更必须同步更新本 ADR 的理由（--update 后需人审 diff）。

## Deletion Test

删掉 painter 层的重导出环，复杂性不会消失——调用方要么改深路径导入
（扩散），要么接受大文件搬迁（搬运）。白名单 + 门禁是当时当地总复杂度最低态。
