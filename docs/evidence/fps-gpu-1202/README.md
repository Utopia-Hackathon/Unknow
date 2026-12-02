# 帧率实测 · 独显（#19 保留条件）

- 采集时间：2026-12-02T06:14:12Z（本地 14:14）
- 分支 / 基准：`task/d06-gpu-evidence`，基线 origin/main `07dd75b`
- 目标页：`http://127.0.0.1:4173/legacy.html?debug=1`（`vite preview` 出的生产构建产物）
- 原始数据：[`fps-gpu.json`](./fps-gpu.json)

## 机器（如实标注）

| 项 | 值 |
| --- | --- |
| GPU（实测渲染器） | **NVIDIA GeForce RTX 4060 Laptop GPU** |
| 渲染器字符串 | `ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| vendor | `Google Inc. (NVIDIA)` |
| 软渲染疑似 | `false` |
| CPU | Intel Core i7-14650HX |
| 浏览器 | Chrome 135.0.7049.96，Windows |
| 视口 | 1440×900 @ DPR 1（实测 `innerWidth/innerHeight` = 1440/900） |

> **这是独显，不是核显。** 同机还有 Intel UHD 集显，Chrome 默认会选它——首轮探针实测拿到的是
> `ANGLE (Intel, Intel(R) UHD Graphics …)`。本轮用 `--force_high_performance_gpu` 强制切到 4060 后才取数，
> 渲染器字符串已由 `check-fps.mjs` 独立记录在 JSON 的 `glRenderer` 字段，可核对。

## 读法

```bash
npm run build
npm run preview -- --port 4173
chrome --remote-debugging-port=9444 --remote-allow-origins=* \
       --user-data-dir=<独立目录> --no-first-run --no-default-browser-check \
       --force_high_performance_gpu http://127.0.0.1:4173/legacy.html?debug=1

node scripts/check-fps.mjs --port 9444 --width 1440 --height 900 \
     --url "http://127.0.0.1:4173/legacy.html?debug=1" \
     --out docs/evidence/fps-gpu-1202/fps-gpu.json
```

## 读数

| 项 | 值 |
| --- | --- |
| 样本 | 120 帧（预热 8s 后开始计数，`sampling.shortfall = false`） |
| **fpsMedian** | **56.2** |
| fpsMin | 53.8 |
| **frameMsP95** | **18.3 ms** |
| frameMsMax | 18.6 ms |
| 最终档位 | **L0** |
| 降档 / 回升 | **0 / 0**（`drops = []`、`ups = []`） |
| pixelRatio | 1.0 |

## 按 RUNBOOK 判定表判定

| 条件 | 要求 | 实测 | 满足 |
| --- | --- | --- | --- |
| `fpsMedian` | ≥ 30 | 56.2 | ✅ |
| `frameMsP95` | ≤ 50 ms | 18.3 ms | ✅ |
| `levelChanges.dropCount` | = 0 | 0 | ✅ |

**结论：通过**（三项全满足）。

## 如实说明的限制

1. **56.2fps 而不是 60**：`requestAnimationFrame` 在 1440×900 / DPR1 下被垂直同步压在 60 附近，56.2 的
   中位来自窗口内偶发的 18.6ms 帧，不是渲染压力导致的掉帧。`droppedAt = []`、`panicStreak = 0` 也支持这一点。
2. **只覆盖 `/legacy.html`**：`?debug=1` 的 `window.__perf` 钩子当前只挂在 legacy 页（见下节缺陷），新主页面
   `index.html` 没有这个钩子，因此**这一次没有测到新场景（8 层楼）的帧率**。
3. **单次会话**：`check-fps.mjs` 自己写明「本文件是一次会话的采样结果，不是判据结论」。本文件是把读数按
   RUNBOOK 表逐条对完之后给出的判定，判定权仍归 #19 的 owner。
4. 未覆盖长时稳定性（#92）。

## 附：发现的缺陷（已单独开 issue，不在本文件修）

`index.html`（新主演示）**没有挂 `window.__perf`**，导致 `check-fps.mjs` 对新场景直接 `exit 2`
「页面里没有 `window.__perf`」。同一条命令打 `index.html` 复现：

```
$ node scripts/check-fps.mjs --port 9444
采样失败：页面里没有 window.__perf —— 目标 URL 必须带 ?debug=1（当前：http://127.0.0.1:4173/?debug=1）
exit=2
```

而 `legacy.html?debug=1` 里 `typeof window.__perf === 'object'`，同一个 dist、同一个浏览器。

—— D（2296033235）
