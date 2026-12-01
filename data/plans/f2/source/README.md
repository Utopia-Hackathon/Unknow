# f2 plan source

| item | value |
| --- | --- |
| source image | `微信图片_20261130200636_572_14.jpg` (new set #2 of 8) |
| kind | flat-colour vector render of the mall floor plan (no text, no floor label) |
| floor mapping | **confirmed by owner 2026-12-01**: new set ##1-#8 = F1-F8, so #2 -> f2 |
| pipeline | adaptive palette (top10) -> purple/beige = units, blue-grey = corridor/void -> marching squares -> RDP 1.4px -> scale to 1000px width |
| blocks | unit 27 + void 14 |
| structure check | plan-svg.mjs --check OK (only unnamed WARN) |
| known limits | block granularity = source granularity (adjacent shops share one polygon); unnamed; scale uncalibrated; px/m differs per floor |
