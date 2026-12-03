# 走廊动线（plan.json · corridors）

来源：Issue #141 遗留 5「#106 原验收第 5 条：从主扶梯口沿 corridors 能走到该层每一家店门口」。

## 格式

每层 `data/plans/f<层>/plan.json` 新增 `corridors` 字段：

```json
"corridors": {
  "cell": 0.25,                 // 栅格边长（米）
  "freeAreaM2": 2667.0,         // 楼板内非地块面积
  "mainAreaM2": 2649.0,         // 最大连通域（主走廊）面积
  "coverage": 0.993,            // mainArea / freeArea
  "polys": [ [[x,y],...], ... ],// 主走廊的面（米制，与 plan.json 同坐标系）
  "doors": [ {"unit":"b003","door":[x,y],"ok":true}, ... ]
}
```

## 做法

1. 0.25 m 栅格化该层所有 `unit` 地块；
2. 楼板范围取全部块（含 void）的凸包，扣掉地块 = 自由空间；
3. 自由空间取最大连通域为主走廊（中庭/扶梯都在里面）；
4. 每个 unit 找最近的主走廊栅格作为门口点；
5. marching squares 把主走廊描回多边形（RDP 简化 1.6 px）。

## 校验

```bash
node scripts/check-corridors.mjs
```

判据：coverage ≥ 0.95、走廊面非空且至少一块 > 5 m²、每个 unit 都有 door 且落在主走廊、door 不越出楼板包络。
当前八层：覆盖率 0.988–1.000，门口 76/76（f1）… 42/42（f8），**全部通过**。

## 边界

- 这是**面 + 连通性**，不是像素级中心线折线；渲染动线若要折线，需在建模侧对 `polys` 取骨架。
- `plan.json` 由 `scripts/plan-svg.mjs` 生成；**重跑该脚本会覆盖 `corridors` 字段**，需再跑一次 `work/corridors/build_corridors.py`。
- 走廊面来自栅格，边界有 0.25 m 量化误差。
