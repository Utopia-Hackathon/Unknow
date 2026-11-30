# 平面建模引擎 · f1 跑通证据（2026-11-30）

`src/planModel.js` 吃 `data/plans/f1/plan.json`（1F 平面 SVG 描摹，87 地块 + 43 内部空场）直接出几何。

| 图 | 内容 |
| --- | --- |
| `f1-blocks.png` | 单层视图：87 个地块体块（紫/灰）与走廊地面，形状与 `plan-indexed.svg` 逐块对应 |
| `f1-shell-all.png` | 「全部」视图：地块凸包的外壳（四面墙 + 顶） |

无名字、无贴图（D015 第二阶段）；scale 12px/m 为暂定值，等比例尺依据校准。
复现：`npm run preview` → 打开 `/plan.html`。
