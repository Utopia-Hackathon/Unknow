# 冻结态复核（2026-12-02 20:00，C 本机）

对象：`origin/main` **`51df77f`**（含 #135 真机证据 + #143 几何门禁 + #144 f8 命名），
生产构建（`npm run build` → `vite preview --port 4173`），Chromium 1440×900，
GPU `ANGLE (Intel, Mesa Intel(R) Graphics (ARL), OpenGL 4.6)`，Node 22。

## 读数

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 全量单测 | `node --test src/*.test.mjs src/engine/__tests__/*.test.mjs` | **129/129**，0 fail |
| 引擎契约（验收模式） | `node scripts/check-engine-contract.mjs --require` | **PASS 19 / FAIL 0 / WARN 1 / SKIP 0**；WARN 为已知数据缺陷 s02/s10（#142） |
| 浏览器验收探针（legacy） | `node scripts/check-acceptance-cdp.mjs --port <p> --url legacy` | **PASS 7 / FAIL 0 / WARN 0 / SKIP 1**（A12-5 仅纯函数可判） |
| A13-4 入口连续导航 | `node scripts/check-a13-ride.mjs --port <p> --out <dir>` | **5/5 PASS**：30 个不同位姿、31 个不同 sha、z 29.6→7.0、y 抬升 28.0m、floor all→f8 |
| 新主场景帧率 | `node scripts/check-fps.mjs --port <p> --url http://127.0.0.1:4173/?debug=1` | 中位 **59.9fps**、P95 16.8ms、档位 L0、未降档 |
| 新主场景结构 | `?debug=1` 控制台钩子 | 8 层、2 塔楼（体量示意）、339 店铺体块；`__perf` / `__dashboard` / `__scene3d` 均为 object |
| 主场景看板 | 点「经营看板」 | 主指标 **56.1%**、n=41、数据源为引擎（无红色兜底横幅） |
| 控制台 | `/` 与 `/legacy.html` | **0 error**（两页均是） |

## 截图

| 文件 | 内容 |
| --- | --- |
| `app-main.png` | `/` 全部视图：8 层裙房 + 横向翼片 + 主塔/次塔；顶部楼层条 + 经营看板入口 |

## 边界

- 这是 C 侧的**构建/浏览器层复核**，不替代 A 的验收判定（A13 已由 A 于 19:35 判通过，ACCEPTANCE v0.5.0）。
- 帧率读数来自本机核显（Intel Arc），不能替代评委机；#19 仍是 owner 判的「有条件通过」。
- A12-5 在 DOM 侧无法构造，记为 SKIP，不算通过。
