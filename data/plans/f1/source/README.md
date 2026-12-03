# f1 plan source

| item | value |
| --- | --- |
| source image | `微信图片_20261130200636_571_14.jpg` (new set #1) |
| kind | flat-colour vector render of the mall floor plan (no text, no floor label) |
| floor mapping | **confirmed by owner 2026-12-03**: annotated n578 plan = 8F, so new set #1 = 1F; #1 -> f1 |
| replaces | 用户在 #121 提供的 1F 矢量样例（87 块，形状比 1.29，与其余层叠放时外溢约 3m） |
| pipeline | adaptive palette -> units/void -> marching squares -> RDP 1.4px -> `--fit-area 4425` 转米制 |
| blocks | unit 67 + void 5；包围盒 54.8×80.8 m，形状比 0.68 |
| structure check | plan-svg.mjs --check OK（仅未命名 WARN） |
| known limits | 块粒度=源图粒度；未命名；比例尺为等面积假设，非实测 |
