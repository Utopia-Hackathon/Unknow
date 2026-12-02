# A13 整栋楼外观完整性 · 真机 GPU 实测（2026-12-02）

- 执行：D（2296033235）
- 基准：origin/main `de9b522`（合入 #137 入口导览修复后全套重跑；此前首轮于 `07dd75b`），分支 `task/d06-gpu-evidence`
- 目标页：`http://127.0.0.1:4173/legacy.html?debug=1`（`vite preview` 生产构建产物）
- 采集脚本：
  - `node scripts/capture-a13-views.mjs --port 9444 --out docs/evidence/a13-gpu-1202 --width 1440 --height 900 --url legacy`
  - `node scripts/check-a13-ride.mjs --port 9444 --url http://127.0.0.1:4173/legacy.html --json`
- 原始元数据：[`manifest.json`](./manifest.json)（17 张图位姿、渲染器字符串、consoleErrors）、[`ride-check.json`](./ride-check.json)（`check-a13-ride.mjs` 34 帧复测输出）

## 环境

| 项 | 值 |
| --- | --- |
| GPU | **NVIDIA GeForce RTX 4060 Laptop GPU**（独显，`--force_high_performance_gpu` 强制） |
| 渲染器字符串 | `ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| 视口 | 1440×900 @ DPR 1 |
| 浏览器 | Chrome 135.0.7049.96 / Windows |
| 控制台错误 | 0 条（`manifest.json` `consoleErrors: []`） |
| 采集时机 fps | 40.5–41.0（截图脚本期间采样；正式帧率判据以 [`fps-gpu-1202/`](../fps-gpu-1202/README.md) 专用 `check-fps.mjs` 实测为准） |

> 沙箱此前 6 种 WebGL 配置全部起不来，本轮拿到硬件渲染的真实画面。

## 逐条判定

判据按 ACCEPTANCE §2.2。**本文件是 D 的实测记录，判定权归 A，不替代 A 的独立复核。**

### A13-1 四面墙闭合 —— **PASS**

四方位各 1 张 + 东北角补 1 张：

| 图 | 方位 | 观察 |
| --- | --- | --- |
| `a13-1-exterior-south.png` | 主入口面（南） | 立面完整，入口门洞可见，标注「主入口（南侧）」 |
| `a13-1-exterior-east.png` | 东立面 | 立面完整闭合 |
| `a13-1-exterior-north.png` | 北立面 | 立面完整闭合 |
| `a13-1-exterior-west.png` | 西立面 | 立面完整闭合 |
| `a13-1-exterior-ne.png` | 东北角 | 两墙接缝连续，无缺口 |

四面与转角均连续，**未观察到「透空看到内景」的缺口**。

一处需要 C 知悉的现象（未判为 FAIL）：东立面图左下方有一小块白色三角形几何体伸出楼体轮廓外
（`a13-1-exterior-east.png` 约 (480, 600) 处；`a13-1-exterior-west.png` 约 (945, 553) 处也能看到同一物件的另一侧）。
它不是墙体缺口，而是某个附属几何件（可能是入口雨棚或补板）**落在了外壳之外**，外观上是一块「飞出来的白片」。
按 A13-1 字面判据（四面墙闭合、无透空）不影响判定，但答辩截图里会露出来。建议 C 单独看一眼。

### A13-2 屋顶全覆盖 —— **PASS**

`a13-2-roof-top.png`：俯视视角，屋面完整覆盖全部外轮廓，边缘一圈女儿墙可见，**无任何露天内景**。

### A13-3 无穿透 —— **PASS**

四张贴墙/俯视机位：

| 图 | 机位 | 观察 |
| --- | --- | --- |
| `a13-3-inside-south-wall.png` | 南墙与楼板交接 | 墙面→楼板连续，无背面剔除失败（无「看见墙背面/空洞」） |
| `a13-3-inside-north-wall.png` | 北墙与楼板交接 | 同上，墙面与地砖完好 |
| `a13-3-inside-east-wall.png` | 东墙与楼板交接 | 同上 |
| `a13-3-inside-atrium.png` | 中庭边俯看 | 栏杆 + 洞口结构正常，无穿模 |

**未观察到穿模、背面剔除失败或贴地穿透。** 各图右侧/顶部 UI 保持可读，说明首帧后 HUD 未被遮挡。

### A13-4 入口可进（不切层走到目标店） —— **PASS**

> 历史对照：此前在旧 `07dd75b` 上因重复点选触发 `flyToStore` 导致 7 张图字节相同、判为 FAIL（Issue #133）。合入 #137 修复后在当前 `origin/main de9b522` 复测通过。

1. **`capture-a13-views.mjs` 重跑（[`manifest.json`](./manifest.json)）**：
   - 采集 25 次 / 30s，记录 **25 个不同位姿**；楼层序列 **`all → f8`**（约 16.9s 到达 8F `[-2, 9.85, 8.5]`）；
   - 全程面板文案保持「从主入口前往「巴奴毛肚火锅」」，未出现「镜头飞近」；
   - 7 张过程与到达图**字节两两不同**（穿门洞入 1F 大堂 → 沿扶梯连续上升 → 8F 巴奴门前）：
     - `a13-4-ride-01.png`：134,050 B（`ms=894`, `p=[8, -18.17, 28.04]`）
     - `a13-4-ride-02.png`：129,746 B（`ms=1730`, `p=[8, -18.17, 20.06]`）
     - `a13-4-ride-03.png`：143,891 B（`ms=2611`, `p=[8, -18.17, 16.05]`）
     - `a13-4-ride-04.png`：46,236 B（`ms=3396`, `p=[7.59, -18.17, 10.98]`）
     - `a13-4-ride-05.png`：247,045 B（`ms=4335`, `p=[6.53, -17.70, 7]`）
     - `a13-4-ride-06.png`：112,971 B（`ms=5159`, `p=[9.97, -14.17, 7]`）
     - `a13-4-arrive.png`：258,555 B（`f8`, 巴奴毛肚火锅门口正面）

2. **`check-a13-ride.mjs` 复现二次点选断言（[`ride-check.json`](./ride-check.json)，`clickedAgain=true`）**：

```text
PASS  ride-not-cancelled    入口导览没被二次点选顶掉（全程不出现「镜头飞近」）｜未出现
PASS  camera-continuous     相机位姿连续变化（≥4 个不同位姿）｜23 个不同位姿 / 34 次采样
PASS  entered-building      真的穿门洞进楼（z < 16 且 y 抬升 > 1 层）｜z 7.0…29.6｜y 抬升 28.0m
PASS  shots-differ          沿途截图确实不同（≥4 个不同 sha）｜23 个不同 sha / 34 张
PASS  arrived-target-floor  终点切到目标层（f8）｜floor 序列 all → f8
```

**结论：按 A13-4 字面判据（从 1F 入口出发、不切层连续走进 6F 或以上，#133 队长裁决口径）成立，5 项断言全 PASS。**

### A13-5 1–5F 背景铺位合规 —— **PASS（数据层 + 点击层）**

脚本自报：

```
A13-5 1F 铺位点击无店卡：PASS
A13-5 带 storeId 的体块按层分布：{"f6":4,"f7":12,"f8":24}
```

- 点 1F 铺位：无店卡弹出、无导航触发；
- 带 `storeId` 的体块只分布在 f6/f7/f8，**1–5F 零个**，与 `data/stores.json` 只有这 3 层一致。

## 汇总

| 编号 | 结论 | 依据 |
| --- | --- | --- |
| A13-1 四面墙闭合 | **PASS** | 4 方位 + 东北角 5 张图 |
| A13-2 屋顶全覆盖 | **PASS** | 俯视图 |
| A13-3 无穿透 | **PASS** | 4 张贴墙/俯视机位 |
| A13-4 入口可进 | **PASS** | `de9b522` 复测：7 图字节各异 + 25 采样连续移动 + `check-a13-ride` 5/5 PASS |
| A13-5 1–5F 铺位合规 | **PASS** | 点击无店卡 + storeId 分层 0/4/12/24 |

## 边界

- 本文件是**一次实测**，不构成验收通过；A13 的判定权归 A（`docs/ACCEPTANCE.md` §2.2）。
- 未测：GPU 机长时稳定性、低端设备表现、其他浏览器（只测 Chrome 135）。
- A13-1 的白片已保留记录，A13-4 已由 #137 修复并完成复测；本文件不改业务代码、不改验收表。

—— D（2296033235）
