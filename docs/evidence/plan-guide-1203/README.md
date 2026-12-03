# 新页（/）导览取证 · #147 第 2 步（路 B）

日期：2026-12-03/04　执行：C　基线：`9108465`（#154 合入后）

## 这条为什么这样做

A 在 #147 把方向从「plan ↔ stores 相似变换」改成**路 B（plan 坐标自足）**：新房 3D 的店铺几何
来自 `plan.json` blocks，`stores.json` 的示意坐标从未进入场景。所以导览只用 `plan.json` +
`CALIBRATION.json`，不拿示意值凑锚点。

四段口径逐条落地（`src/planNavigation.js` + `src/planGuide.js`）：

| 口径 | 实现 | 单测 |
|---|---|---|
| 门口点变换 `wx=px+dx; wz=-py-dz` | `doorToWorld` | ✔ f8 例 `[-26.63,-16.88] → [-26.30,16.50]` |
| 门口吸附 ≤1.5m / 0.15m 步长 | `snapToWalkable` | ✔ 真实 f8：直接 6/42 → 吸附 41/42 |
| 路径节点二次过滤（走廊面只当引导） | `filterRouteNodes` / `buildSameFloorRoute` | ✔ 楼板外节点不硬落 |
| 跨层折线、落点走第 1 步变换 | `buildCrossFloorRoute` | ✔ 层间 y 连续、落差 4m |

## 关键读数（复现 A 的实测，证明路 B 卡点只是吸附）

用真实 `data/plans/f8/plan.json` 的 42 个门口点：

- 直接变换可站：**6/42**（与 A 在 #147 的实测一致）
- 环形吸附后可站：**41/42**，中位吸附 0.30m、最大 ≤1.5m
- 1 个吸附不到的点如实丢弃，不硬落

`node --test src/planNavigation.test.mjs` → **9/9 PASS**。

## 截图

- `00-overview.jpg`：总览（裙房 + 双塔 + 横翼片，外观未回归）
- `ride-00..07`：**入口导览 → 8F 太二**途中；文件名带相机 y（y2→y3→y5→y6→y13→y19→y26→y30），
  高度单调上升，证明连续上行
- `99-arrive.jpg`：到达 8F 太二门口
- `ride-timeline.json`：10 个采样点的 `floor + 相机位姿`

> 观感说明：终点镜头贴近店面，是因为 b011 位于大厅中心、四周都是铺位，`standOff` 最多退 1.5m
> 就会撞到相邻店（旧页 `standPointFor` 同样受限）。这是几何限制，不是 bug，未为观感挪动落点。

## 探针（可复跑）

```sh
npx vite --port 4173          # 或 npx vite preview --port 4173
# 用 Playwright 起 chromium 带 --remote-debugging-port=9444（直接起 chrome 会崩，见 RUNBOOK）
node scripts/check-plan-guide.mjs --port 9444 --samples 24
```

判据：动画期间全程 `floor=all`（不切层）、相机 y 单调不降且单帧跳变 <4.6m、不同机位 >3、
终点落 f6/f7/f8。当前：**PASS｜动画帧 21｜不同机位 21｜最大 y 跳变 2.81m｜终点 f6**（无目标店版）。

## 数据待补（如实标，不假装能导）

- **入口门洞精确坐标**：plan 系无权威来源。起点取 `corridors.polys` 的 1F 南缘可走点，
  UI/证据标「门洞精确坐标待现场核」，不混用 `building.js` 的旧契约系 `ENTRANCES`。
- **f1–f7 零命名**：`names.json` 0 命名，点店跳门口只对 f8 已命名店可用，其余返回 `ok:false`。
- **歧义块**：如「果雨吧」挂 b012/b032 两块，标 `ambiguous` 不落点。
- **层间扶梯**：plan 系无扶梯坐标，层间折线取各层走廊锚点，是拓扑级示意，非实测扶梯轴线。
