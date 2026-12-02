# 八层平面建模 · 证据（2026-12-02）

`src/planModel.js` + `data/plans/f1..f8/plan.json`（平面 SVG 解析）→ `/plan.html` 可逐层查看。

| 图 | 内容 |
| --- | --- |
| `00-all-floors.png` | 八层叠放（外壳收起，只看楼层几何） |
| `01-f1.png` … `08-f8.png` | 各层单看：地块体块（紫/灰）+ 走廊地面 |
| `09-shell.png` | 「外壳」开关打开：全部地块凸包的四面墙 + 顶 |

复现：`npm run build && npm run preview` → `/plan.html`（楼层按钮切层，外壳可开关）。

方法、假设与风险：`data/plans/CALIBRATION.md`。
数据来源：f1 = 用户提供的矢量样例；f2–f8 = 队友描摹稿（新2–新8，PR #129，楼层归属已确认 新k→fk）。

**边界**：无名字、无贴图（D015 第二阶段）；比例按「八层楼板等面积」假设等比校准，
缺一个实测尺寸锚点；f1 样例与批量稿外形比不同，叠层时 1F 外溢约 3m（见 CALIBRATION §3）。
