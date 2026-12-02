# 新建模主场景收口取证（2026-12-02）

对象：`/`（新建模主场景，`src/planApp.js`）+ `/legacy.html` 回归。环境：Chromium（Playwright），1440×900，
`--use-gl=angle --use-angle=gl`，真机 GPU `ANGLE (Intel, Mesa Intel(R) Graphics (ARL), OpenGL 4.6)`。

| 文件 | 内容 |
| --- | --- |
| `01-all-towers.png` | `/` 全部视图：8 层裙房 + 白色横向翼片 + 主塔/次塔（体量示意）+ 顶部看板/搜索入口 |
| `02-dashboard.png` | `?dash=1`：经营看板打开，主指标 56.1% / n=41 / 事件流 24 条 / 数据源为引擎（无红色兜底横幅） |
| `03-search-f8.png` | 搜索「巴奴」→ 自动切到 F8、右下面板出门店卡，塔楼随单层视图收起 |
| `04-all-again.png` | 回到「全部」视图（搜索后复位） |
| `05-legacy-dashboard.png` | `/legacy.html?dash=1`：看板 CSS 拆到 `dashboard.css` 后旧页无回归，主指标同为 56.1% |
| `06-legacy-textures.png` | 旧页外观；同时用于核对 9 张归一幅全部 200、无 404（网络面板读数见提交说明） |

读数（同一轮）：

- `__perf.dump()` = `{ level: 'L0', fpsMedian: 59.9, frameMsP95: 16.7, droppedAt: [] }`
- `model.towers.length = 2`，`bounds.topY = 32`，`bounds.towerTopY = 132`
- 控制台 error：0（`/` 与 `/legacy.html` 均为 0）

未通过项：`check-acceptance-cdp.mjs` 在 `/legacy.html` 报 `A07-scenario` FAIL（加 6 人桌 2 张处饱和，
4→8 读数不变）。已在 `main` `a941c49` 干净副本复现同读数，非本次改动引入；根因与建议见
`docs/MODEL_REPLACE.md` §6.1。
