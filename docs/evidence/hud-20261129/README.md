# HUD 证据：`?debug=1` 角标（2026-11-29）

> **本目录是「缺陷证据 + 修复效果对照」，不是「main 已修复」的证明。**
> 截至 main `e3bc7923`，`src/perf.js` 的 blob 仍为 `b788816c`，**下面这个缺陷仍在主干上**。

## 一、两张图（唯一变量 = 一行补丁）

同视口（1422×804）、同裁剪区（右下 `x=w-380, y=h-170, 380×170 @2x`）、同一份构建产物。

| 图 | 打开方式 | `#perf-hud` | `window.__perf` | 读数 |
| --- | --- | --- | --- | --- |
| `before-main-no-hud.png` | `/?debug=1` | **不存在** | `object` | `level L0 / fpsMedian 59.9 / samples 120` |
| `after-local-patch-with-hud.png` | `/?debug=1` | 存在，可见 | `object` | 同上，HUD 文本 `L0  60 fps / P95 16.8ms  max 17ms / n=120` |

`window.__perf` 在两张图里都是 `object`——**说明 `cfg.debug` 确实为真、采样确实在跑**，缺的只是那块角标。这不是「参数没生效」，是渲染路径断了。

## 二、缺陷

`src/perf.js`，`frame()` 末尾（main `e3bc7923` 为第 195 行）：

```js
if (hudEl && ts - lastHudTs > cfg.hudIntervalMs) {
  lastHudTs = ts;
  updateHud();
}
```

`hudEl` 只在 `renderHud()` 内惰性创建，而 `renderHud()` 的调用点只有 `setLevel()`（档位变化时）。推论：

- **发生过降档** → `setLevel()` → `renderHud()` → HUD 出现；
- **没发生降档**（帧率稳、`droppedAt: []`）→ `hudEl` 恒为 `null` → `hudEl &&` 短路 → **HUD 永不出现**。

后果：#82 验收项「`?debug=1` 下 HUD 显示档位 / fps / P95 / max / n」在**帧率正常的机器上恰好失效**——而那正是最需要看 HUD 的场合。#82 里 C 给的 HUD 文本（`L2 15 fps …`）来自**软渲染降档**会话；换到硬件加速、`droppedAt: []` 的会话就取不到。

## 三、修复（1 行，**未入库**，`src/` 归 C）

```diff
-    if (hudEl && ts - lastHudTs > cfg.hudIntervalMs) {
+    if (cfg.debug && ts - lastHudTs > cfg.hudIntervalMs) {
```

`updateHud()` 内部即 `renderHud()`，后者自身已做 `if (!cfg.debug) return` 与惰性创建，所以放开前置条件即可。`debug` 为假时该分支每 `hudIntervalMs` 空转一次，无 DOM 操作、不建元素，开销可忽略。

单测建议（`src/perf.test.mjs` 现有 14 条基础上新增）：用最小 `document` stub（`createElement` / `body.appendChild`）断言「debug 模式下 frame() 跑过 `hudIntervalMs` 后 `#perf-hud` 被创建」；再断言「debug 为假时永不创建」。

## 四、复现

```bash
npm ci && npx vite build
# 起静态服务：必须多线程，单线程 python -m http.server 顶不住 Chrome 并发（net::ERR_EMPTY_RESPONSE）
# Chrome ≥136 必须独立 --user-data-dir，否则 --remote-debugging-port 静默失效
chrome --headless=new --remote-debugging-port=9333 --remote-allow-origins=* \
  --user-data-dir=<临时目录> --no-first-run --window-size=1440,900 \
  "http://127.0.0.1:<port>/?debug=1"
# CDP: Page.enable → Runtime.enable → Page.bringToFront
#      → Runtime.evaluate: `!!document.querySelector('#perf-hud')`
```

## 五、环境戳与边界

- Windows 11 / Chrome 158.0.8127.37 `--headless=new`，`--window-size=1440,900`（实际视口 1422×804）
- 渲染：`ANGLE (Intel, Intel(R) UHD Graphics, D3D11)` 核显硬件加速
- 采样（两次独立运行一致）：`level L0` / `fpsMedian 59.9` / `frameMsP95 16.8` / `frameMsMax 17` / `samples 120` / `droppedAt []`
- 旁证（对 #91 的补充）：修复前的首跑出现 `frameMsMax 1966ms` 单帧（着色器编译）但**未降档**——旧判据「单帧 <15fps 直落 L2」在此必然触发，说明 #91 的「连续 3 帧」改动有效
- 边界：**单机单次会话**，不作帧率达标证据；#19 的判定见 `docs/ACCEPTANCE.md` v0.3.9
