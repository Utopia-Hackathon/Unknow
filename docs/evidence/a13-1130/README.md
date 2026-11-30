# A13 浏览器层取证（2026-11-30，C 侧）

> 这是 **C 提供的证据与取证工具**，不是 A 的独立复核结论。判定权在 A
> （AGENTS §6「编码助手检查不记作另一位人工独立复核」；`docs/evidence/A13-REVIEW-1130.md`）。
> A 的沙箱起不了 WebGL（记 SKIP），所以这批图的定位是：**A 在有 WebGL 的机器上可以
> 用同一条命令跑出同样的图**，而不是「替 A 判通过」。

## 怎么复现

```bash
npm run preview -- --port 4173
chrome --remote-debugging-port=9333 --remote-allow-origins=* \
       --user-data-dir=<独立目录> --no-first-run --no-default-browser-check \
       --use-gl=angle --use-angle=gl --enable-gpu --ignore-gpu-blocklist \
       'http://localhost:4173/?debug=1'
node scripts/capture-a13-views.mjs --port 9333 --out docs/evidence/a13-1130
```

零依赖（Node 22 内置 fetch/WebSocket），机位写死在脚本里（`window.__view.setPose`），
谁跑都是同一组图。`?debug=1` 只为取 `__perf.stats()` 的帧率数字，截图前脚本会把 HUD 藏掉。

**注意**：脚本跑完会把页面还原到「全部 + 总览」，但 `check-acceptance-cdp.mjs`
默认假设页面是刚加载的，两个脚本连续跑请先 reload 一次，否则 A01 会误报。

## 本批证据对应哪条判据（`manifest.json` 是机读版）

| 判据 | 图 / 字段 | 这批图能证明什么 | 不能证明什么 |
| --- | --- | --- | --- |
| A13-1 四面墙闭合 | `a13-1-exterior-{south,east,north,west,ne}.png` | 四个立面 + 斜角接缝处没有透空缺口；外墙从外侧连续 | 「贴墙走不穿模」（那是 A13-3）；多体块（没有依据，见下） |
| A13-2 屋顶全覆盖 | `a13-2-roof-top.png` | 俯视屋顶是一整块，无露天 | 屋顶构造真实性（只是程序化平板） |
| A13-3 无穿透 | `a13-3-inside-{south,east,north}-wall.png` | 从楼内看墙：墙是实的（修复前背面被剔除、墙是透明的）、楼板与外墙之间没有黑洞（裙板）、吊顶存在 | 连续走动全程不穿模（静态机位，逐点可查） |
| A13-4 入口可进 | `a13-4-ride-01..06.png` + `a13-4-arrive.png`，`checks.a13_4_finalFloor` | 从主入口点选目标店后镜头连续走位（途中跨层），终点落到 `f8`、镜头正对巴奴门头 | 动画帧率（见 manifest 各 pose 的 fps） |
| A13-5 1–5F 不可点 | `checks.a13_5_*` | ① 点 1F 画布中心，`#panel` 不变（无店卡）；② 场景里带 `storeId` 的体块只在 f6/f7/f8（f6:4 / f7:12 / f8:24），1–5F 一个都没有——点击命中也找不到店 | 「每一个 1–5F 铺位都点过一遍」（未穷举，但 storeId 分布是硬约束） |

所有机位的帧率：**59.9fps**（1440×900，核显 `ANGLE Intel Mesa (ARL)`）。
`checks.consoleErrors` 为空；`uncaught` 见 manifest。

## 这批图背后的代码修复（2026-11-30，C）

取证时先抓到三个真缺陷，已修，图是修完之后拍的：

1. **墙从内侧是透明的**（`shell.js`）：外墙材质默认 `FrontSide`，站在楼里命中的是背面 → 被剔除 →
   抬头就是夜空。`A13-REVIEW-1130.md` §A13-3 写的「墙 DoubleSide」当时并不成立，现已改成 `DoubleSide`。
2. **背景铺位悬在楼板外**（41/222 家，判读矩形比楼板轮廓大）：新增 `fitToSlab`（先按中心内收、
   再朝楼板内侧平移，上限 5m / 0.6 倍），32 家收/移、2 家（SKECHERS、李宁）对不上不画；
   明细在 `window.__sceneReport` 的 `insetForSlab / movedForSlab / skippedOffSlab`。
3. **楼里抬头是夜空、轮廓与外墙之间有空带**：每层加吊顶（第一人称开）与 8cm 低的暗色裙板。
   裙板是**空带的视觉补丁**，不是真楼板——判读轮廓偏小（1F 南侧差约 6m），正交图（#106）到位后应消失。

顺带把 1F 立面做成临街玻璃带（只改材质分带，不加体量、不落品牌）。

## 边界（照实说）

- 单测 81/81、`vite build`、assets/stores/field-log/engine `--require`/dashboard `--strict`
  全过；`check-acceptance-cdp.mjs` **7 PASS / 0 FAIL / 1 SKIP**（与改动前一致）。
- 仍待 A 判：A13 主表状态、A08 手工复核、A13 的「多体块」维度——`MASSING` 仍是单一体块，
  塔楼没有平面/高度依据（等小程序 3D 图截图），这批图**不覆盖**多体块判据。
- 1–5F 的背景铺位贴图通道（`bgManifest`）仍未接：D014 已签，但 `field-1129/bg/` 素材未到（B）。
- A13-3 是静态机位；「贴墙走全程」需 A 用第一人称实走复核（A08 同理）。
