# #149 正弘城外立面与 8F 样板复核

基线为 `db88f7a`。该提交包含 issue 指定的 `5d3e1453`，两者的首页场景、塔楼体量和 8F 平面相同。沿用现有外壳包络、塔楼投影和楼层标高。建筑尺寸、准确层数、裙房分带标高及各立面方向仍待 #141 校准。

| 要素 | 仓库资料 | 对应场景与取景 | 结论 |
| --- | --- | --- | --- |
| 双塔高低、前后错位、冷灰蓝幕墙 | [街角全景](../../../public/assets/zhenghongcheng/official/building-1.jpg) | `tower-a`、`tower-b`；街角机位看主塔左、次塔右 | 照片可见高低和遮挡关系；现有投影、标高和窗格节距为近似 |
| 裙房低区分格玻璃、浅色分带 | [街角全景](../../../public/assets/zhenghongcheng/official/building-1.jpg)、[沿街广场](../../../public/assets/zhenghongcheng/official/building-5.jpg) | 街角及低区幕墙近景；沿现有裙房轮廓。旧 `plan-shell-band` 的浅色横翼片由 `plan-facade-stone-fin` 承担，低区横向分层由 `plan-facade-low-spandrel` 表达 | 照片可见材质、横向层次和窗格；统一包络与分带尺寸为近似 |
| 门框、雨棚底、铺装交接 | [入口近照](../../../public/assets/zhenghongcheng/official/building-2.jpg)、[沿街广场](../../../public/assets/zhenghongcheng/official/building-5.jpg) | 以低区幕墙取景 | 照片可见构造；对应裙房立面和入口落位待核，供 #147 交接时复核 |
| 北侧中庭及相连餐饮走廊 | [8F 手写标注](../f8-naming-1202/annotated.jpg)、[地块](../../../data/plans/f8/plan.json)、[命名表](../../../data/plans/f8/names.json) | `w001` 南侧及西南转角，沿 `b011` 与 `b003` 之间 | 中庭边界和铺位身份可查；门面朝向由平面和现有通道推定，门洞位置待核 |
| 走廊饰面和门面 | [太二现场照](../../../public/assets/zhenghongcheng/field-1129/s02-taier.webp) | `b011`；邻段 `b003` 南京大牌档 | 太二照片确认店面和周边饰面，照片在 `b011` 的具体墙段待核；两处采用中性框架。地面分缝、栏杆和灯带均为构造近似 |
| 南侧待补位置 | [8F 手写标注](../f8-naming-1202/annotated.jpg)、[命名表](../../../data/plans/f8/names.json) | 巴奴、山缓缓 | 有名称标注，源图缺可落位地块；待 #141 补图后再核 |

## 同机位对比

改前为 `db88f7a`，改后为 `2fb27ea`。两套生产构建分别在同一台 Windows 设备的 Chrome 上访问 `/?debug=1`。截图视口均为 1440×900，DPR 1，机位用场景世界坐标 `[x, y, z]`（米）。浏览器事件、实际机位和位移见 [改前记录](before-browser.json)、[改后记录](after-browser.json)。

| 场景 | 改前 | 改后 | 相机位置 → 目标 |
| --- | --- | --- | --- |
| 街角全景 | [改前](before-corner.jpg) | [改后](after-corner.jpg) | `[94, 18, 127]` → `[0, 54, -2]` |
| 裙房低区幕墙 | [改前](before-low.jpg) | [改后](after-low.jpg) | `[49, 5, 61]` → `[19, 8, 36]` |
| 8F 俯视 | [改前](before-f8.jpg) | [改后](after-f8.jpg) | `[18, 55, 24]` → `[6.8, 28.4, 11]` |
| 8F 第一人称，向南京大牌档 | [改前](before-eye.jpg) | [改后](after-eye.jpg) | `[4.65, 29.65, 5.83]` → `[11.1, 29.25, 7.02]` |
| 8F 第一人称，转向西南角 | [改前](before-turn.jpg) | [改后](after-turn.jpg) | `[6.15, 29.65, 5.95]` → `[3.3, 29.48, 9]` |

[8F 平面框选图](f8-blocks.png) 标出 `w001`、`b011`、`b003`、栏杆区段和行走方向。两处门框按沿通道的平面边布置，店牌采用命名表中的文字。入口落位、实景门洞朝向及贴图对应墙面待核；#147 可继续据已补资料校准入口，#148 可复用上表铺位对应关系。

## 浏览器检查

- 在生产构建依次走过「全部 → F8 → 第一人称 → W 移动 → Esc → 全部」。改后相机从 `[4.65, 29.65, 5.83]` 行至约 `[8.81, 29.65, 6.60]`。进入 F8 后塔楼和新增外皮收起，退出后恢复；第二个机位确认转角栏杆、局部灯带及通道仍可见。
- 目视检查所拍区段，未观察到新增构件穿入中央行走线、遮住店牌或因裁层悬空。第一人称切换与实走期间未观察到新增同面闪烁；远处吊顶断口在基线与改后均可见，留给后续场景完善。
- 两份构建各记录 0 条控制台错误、0 条页面异常、0 条同源 HTTP 错误；均有 1 条已有的 `THREE.Clock` 弃用提示。
- `npm run build`、`node scripts/check-assets.mjs`、`node --test src/massing.test.mjs src/planScene.test.mjs`（15 项）及 `node --test`（143 项）通过。

## 同设备帧率

Chrome 与 ANGLE D3D11 使用 **NVIDIA GeForce RTX 4060 Laptop GPU**。实际视口 1440×900，DPR 约 1。四次均按 [RUNBOOK](../../RUNBOOK.md#帧率采集与判定19) 在所选视图预热 8s，再读取稳态 120 帧；取数使用 `node scripts/check-fps.mjs --port 9471 --width 1440 --height 900 --url <生产预览首页?debug=1>`，8F 加 `--floor f8`。

| 工况 | P50 FPS | P95 帧时间 | 最差帧 | 最终档位 / 降档 | 原始记录 |
| --- | ---: | ---: | ---: | --- | --- |
| 改前总览 | 56.5 | 18.3ms | 18.9ms | L0 / 0 | [JSON](fps-before-all.json) |
| 改后总览 | 56.2 | 18.4ms | 18.9ms | L0 / 0 | [JSON](fps-after-all.json) |
| 改前 8F | 56.2 | 18.4ms | 18.9ms | L0 / 0 | [JSON](fps-before-f8.json) |
| 改后 8F | 56.2 | 18.3ms | 18.6ms | L0 / 0 | [JSON](fps-after-f8.json) |

改后两个视图在该机均达到 30 FPS 目标，P95 低于 50ms，零降档；交 A 独立复核。
