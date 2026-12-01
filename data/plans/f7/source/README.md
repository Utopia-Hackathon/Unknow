# f7 plan source

| item | value |
| --- | --- |
| source image | `微信图片_20261130200636_572_14.jpg` |
| kind | flat-colour vector render of the mall floor plan (no text, no floor label) |
| floor mapping | **assumption**: new set #2 -> f7 (inferred from previous batch order L8->B1, unconfirmed) |
| pipeline | adaptive palette (top10) -> purple/beige = units, blue-grey = corridor/void -> marching squares -> RDP 1.4px -> scale to 1000px width |
| blocks | unit 27 + void 14 |
| structure check | plan-svg.mjs --check OK (only unnamed WARN) |
| known limits | block granularity = source granularity (adjacent shops share one polygon); unnamed; scale uncalibrated; px/m differs per floor |
