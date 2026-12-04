# 看板结果区视口实测 · #118 第 5 项

日期：2026-12-04　执行：C　基线：`51513ee`（main，含 #153/#155）

## 环境（真机，非沙箱软渲染）

- 视口 **1440×900 @DPR1**
- 生产构建：`npx vite build --outDir dist-verify` → `npx vite preview --outDir dist-verify --port 4180`
- GPU：**Intel Arc（本机核显）**，Chromium headless + `--use-gl=angle --use-angle=gl --enable-gpu --ignore-gpu-blocklist`
- WebGL 实测：`WebGL 2.0 (OpenGL ES 3.0 Chromium)`，有硬件加速

> 注：`vite.config.js` 的 `copyDataDir` 写死拷到 `dist/data`，用 `--outDir dist-verify` 时需手动 `cp -r data dist-verify/data`，否则页面报「没有平面数据」。正式构建走默认 `dist`，不受影响。

## 读数（`#dashboard` 是 100vh 滚动容器）

| 状态 | scrollTop | 结果区 top | 结果区 bottom | 可见比例 |
|---|---|---|---|---|
| 初始打开 | 0 | 1068.6 | 1273.7 | **0%** |
| 拖动中（input） | 0 | 1068.6 | 1273.7 | 0% |
| 松手（change） | 334 | 734.6 | 939.7 | **81%** |

看板 `scrollHeight=1603 / clientHeight=940`（总高约 1603，视口 900）。

## 结论

1. **「拖动中不滚、松手才滚」的设计生效**（#155）：`input` 只重算内容不滚；`change` 触发 `scrollIntoView({block:'nearest'})`，滚 334px，结果区从 0% → **81% 可见**。
2. **初始打开时结果区仍 0% 可见**（top 1068.6 > 视口 900）。首屏只有事件/指标/滑块，看不到「启用前→启用后」。
3. 所以第 5 项：**用户操作后已解决，初始首屏未解决**。判定权归 owner。

## 顺带验证（#157 第三项 / 看板新观感）

- **拖动即时更新** ✔：加桌 3→6 张，`input` 后 250ms 结果区文案已从「其余 3 张已饱和」变为「其余 4 张已饱和」（#140 瓶颈配桌在跑）。
- **拖动中不滚** ✔：scrollTop 恒 0。
- **松手才滚** ✔：change 后滚 334px。
- **无布局跳动** ✔：结果区有固定高度提示槽（`.dash-note-slot`），拖动中未顶动下方 AI 建议。

## 可选小改进（不属 C 改，A 的 #153/#155 范围）

`scrollIntoView({block:'nearest'})` 只滚到 81%（bottom 939.7 略超 900）。改 `block:'center'` 或 `block:'end'` 可让结果区 100% 可见。1 行改动。

## 截图

- `01-dashboard-open.jpg`：初始打开（scrollTop=0，结果区在折叠线以下）
- `04-after-release.jpg`：松手后（已滚 334px，结果区「启用前 56.1% → 启用后 35.0%」可见）
