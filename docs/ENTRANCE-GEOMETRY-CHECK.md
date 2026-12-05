# s02 / s10 entrance 几何离线复核（Issue #171）

> 版本：v1（2026-12-05）｜工具：`scripts/check-entrance-geometry.mjs`｜对应：#171 → #142
>
> **结论先行：两条都无法离线判定为「数据错」，维持 #142 的 WARN，等现场实测。** plan 门点是示意坐标，不是米制真值；两张门头照只证明门头存在与正面样式，没有平面参照物，反推不出米制朝向。

## 复现命令

```sh
node scripts/check-entrance-geometry.mjs          # 人类可读
node scripts/check-entrance-geometry.mjs --json   # 机读
# 退出码 0（读数输出成功，不等于判据通过）
```

## 坐标口径（必须先理解）

- `data/stores.json` 的 `x/z/entrance` = **米制世界坐标**（中庭基准）。
- `data/plans/f*/plan.json` 的 `corridors.doors[].door` = **示意坐标（px）**，按 `CALIBRATION.json` 变换到世界系：`wx = px + dx, wz = -py - dz`（f8: dx=0.33/dz=0.38；f6: dx=0.42/dz=1.25）。
- 两者**不同源**：#147 已确认「plan 坐标自足」路线不读 stores 示意值。因此 plan 门点与 entrance 的距离**只能作旁证，不能当判据**。

## s02 · 太二酸菜鱼（f8，L809A）— 证据不足

| 读数 | 值 | 来源 |
| --- | --- | --- |
| stores entrance（世界） | `[13.54, -0.65]` | `data/stores.json` s02 |
| b011 plan door（示意） | `[1.87, -7.88]` | `f8/plan.json` corridors.doors |
| b011 变换后世界坐标 | `[2.20, 7.50]` | CALIBRATION f8 |
| b011 门点 → entrance 距离 | **13.96 m** | 脚本计算（>4m 阈值） |
| 最近 plan door | `b008` @ `[13.12, 2.87]` → 世界 `[13.45, -3.25]`，距 entrance **2.60 m**，ok=true | 脚本遍历 f8 全部门点 |
| b011 门点到所属 block 各边最短距离 | 0.168 / 0.168 / 0.443（px） | 脚本 `distPointSeg` |
| 该边法向 | `[0.709, 0.706]` / `[-0.201, 0.980]` / `[0.121, 0.993]`，`outward=false`（指向内侧） | 脚本 `edgeNormal` + 质心判定 |
| 落在不临走廊的边 | **false** | 最近边 d=0.168px 且法向朝内 |
| 到 block 外接框距离 | 0.156 px | b011 bbox |
| 到最近走廊多边形距离 | 0.19 px | `corridors.polys` |

**照片核对**：`public/assets/zhenghongcheng/field-1129/s02-taier.webp` 显示「新太二 鲜料川菜 / SICHUAN CUISINE」门头、玻璃门印 `L809A`，与 stores 的 unitNo 一致；**证明门头存在且朝向拍摄者**，但照片是门头特写、无中庭/扶梯参照物，无法反推它在平面图上的米制朝向。

**判定**：**证据不足，维持待核**。b011 门点变换后落在 `[2.2, 7.5]`，距 entrance 13.96m，与「中庭东南侧」方位矛盾；但 b011 的门点可能是其他铺位或示意错位，最近门点 b008 反而距 entrance 2.6m。在缺少米制参照的情况下，不能把 #142 的 `facing=-0.65` 判为「入口在背面」的数据错——那是用 `floorPlan.js` 的门脸法线算的，与 plan 门点不是同一套基准。**不改 stores.json，不删 #142 的白名单。**

## s10 · CGV 影城（f6）— 证据不足

| 读数 | 值 | 来源 |
| --- | --- | --- |
| stores entrance（世界） | `[-11.43, -0.33]` | `data/stores.json` s10 |
| 最近 plan door | `b040` @ `[-12.22, -4]` → 世界 `[-11.80, 2.75]`，距 entrance **3.10 m**，ok=true | 脚本遍历 f6 全部门点 |
| b040 对应 block | kind=unit，areaPx=**6.5**，bbox `x[-12.53,-7.60] y[-3.68,-2.28]` | `f6/plan.json` |
| 指定 CGV block | **无**——f6 plan 未登记 CGV 对应的大铺 | `data/plans/f6/plan.json` |

**照片核对**：`field-1129/s10-cgv.webp` 显示 CGV 影城灯箱门头（IMAX / CULTUREPLEX），**证明门头存在**；照片无平面参照，无法判断门是否在 10×14m 大铺的侧面。

**判定**：**证据不足，维持待核**。CGV 是 10×14m 大进深铺（#142 原题、`floorPlan.js` layout），而 f6 plan 里最近的 b040 只有 6.5px²，不是 CGV 的门。5.44m 的 gap 是用 `floorPlan.js` 的 `facePoint [-6,0]` 算的，那份 layout 与 plan.json 是两套基准。**不能离线确认 5.44m 是数据错还是大铺门在侧面的合理情形**。建议现场补「CGV 门头 + 邻近 2 号电梯厅/扶梯同框」照再判。

## 三选一结论汇总

| 点 | 数据错 | 描述错 | 证据不足 | 依据 |
| --- | --- | --- | --- | --- |
| s02 | ✗ | ✗ | **✓** | plan 门点与 entrance 差 13.96m 且最近门点是 b008；两基准不同源，照片无平面参照 |
| s10 | ✗ | ✗ | **✓** | f6 plan 无 CGV 大铺 block；最近门点 6.5px² 不可能是 10×14m 铺 |

## 边界（严格遵守）

- **未改** `data/stores.json` 任何坐标（B 的 #142 地盘）。
- **未改**门禁白名单 `KNOWN_ENTRANCE_DEFECTS`（C 的地盘）。
- **未**把 plan 示意坐标当米制真值，算不出来就写「证据不足」。
- **未**重跑现场采集；只用了仓库已有 2 张门头照。
