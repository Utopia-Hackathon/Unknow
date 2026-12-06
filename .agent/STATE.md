# 当前状态

- 任务：恢复并收口 `codex/roadshow-atrium-access`，截止 2026-12-06 23:59。
- 分支：`codex/roadshow-atrium-access`，HEAD `231bb769fd25403a9f9f17f451c17e3e532280bb`。
- 基线：远端 main / HEAD 起点 `34af89fb489625920f68273e5520aa1c5ba4629f`。
- 本地工作区 clean；分支已生成 `D:\CodexOutputs\黑客松\codex-roadshow-atrium-access.bundle`。

## 已完成（恢复后实测）

- `src/planScene.js` 从 0 字节恢复并补回入口/电梯依赖接口：
  - 17/17 面外墙补 `userData.edgeIndex`。
  - 8/8 层补 `addShaftOpening()`，重建 slab / ledge / ceiling 开口。
  - `isWalkable()` 支持 `walkRegions` 门洞例外，且不放开中庭阻挡。
- 模型公共入口能开洞、门外/门内连续可走。
- 模型直梯生成 8 层厅门与乘梯流。
- 中庭开洞与商铺重叠候选已审计，未硬造无证据扶梯。
- 自由飞行、第一人称非锁定拖视角、中庭上下移动、3D 点店、电梯呼梯/选层代码已在本分支。

## 验证读数（2026-12-06）

- 逐文件测试：`planScene 14/14`、`planModel 6/6`、`planStorefronts 6/6`、`planWalking.clearance 3/3`、`planEntrance 1/1`、`planLifts 1/1`、`planLiftRide 1/1`、`planNavigation 14/14`，合计 `46/46`。
- `npm.cmd run build` 通过；`dist/index.html` 与单文件各 `2,050,948` 字节。
- `git diff --check` 通过；提交后 `git status --porcelain` 为空。

## 未完成 / 阻塞

- 分支推送被会话网络/审批额度阻塞：普通 push `getaddrinfo() thread failed to start`；提权审批返回 usage limit（17:20 后重试）；GitHub App 连接器建分支 `403 Resource not accessible by integration`。
- 浏览器全链路截图验收未完成：沙箱无法启动 Playwright 浏览器；Chrome 直启/无头也因沙箱限制退出；本机 CDP 9222 未开。复跑命令见 `docs/ATRIUM-OPENINGS-AUDIT-1206.md` 后续 PR 描述。
- 现场入口真值仍 `0/3` 已实测对位；本分支只有 `1/1` 个模型示意入口可用。
- 中庭无扶梯处仍按证据边界处理；电梯接入 `1/1` 组模型示意电梯，不是现场实测对位。

## 下一步

1. 网络恢复后推送 bundle 对应分支：
   `git push -u origin codex/roadshow-atrium-access`
2. 用 `docs/ATRIUM-OPENINGS-AUDIT-1206.md` 和本地读数创建 Draft PR；不合并 main。
3. 用真实 Chrome CDP 复跑自由飞行、入口进入、扶梯、电梯、点店和按钮验收。
4. 现场视频对位后，把示意入口/电梯升级为实测证据；不改状态口径。
# roadshow-atrium-access 状态（13:56 补记）

- 预览已打开：http://127.0.0.1:3425/a/hgm7bvx7st2yqqdizpaxf4bia4@1/
- 人工清单：D:\CodexOutputs\黑客松\roadshow-atrium-evidence\MANUAL-CHECKLIST-1206.md
- 当前时间：2026-12-06 13:58:08 +08:00
- 本地推送重试仍被沙箱网络拦：git ls-remote 返回 getaddrinfo() thread failed to start。
- 已确认的阻断不是代码问题；审批恢复窗口按前次反馈为 17:20 后。
- CDP 本地端口 9222 当前未监听；start-debug-chrome.bat 存在。
- Magpie artifact 查询确认 ID hgm7bvx7st2yqqdizpaxf4bia4 version 1 已发布。
- 下一步：用户人工验收 9 项，或启动 CDP 后自动取证；17:20 后重试推送并创建 Draft PR.

## roadshow-atrium-access 状态（14:31 补记）

- `7099db4` 增加扶梯口绕行接近：按 E 时直达不可走会改用 `findWalkRoute()` 拼接近路线。
- 逐文件测试通过：`planScene 14/14`、`planModel 6/6`、`planStorefronts 6/6`、`planWalking.clearance 3/3`、`planEntrance 1/1`、`planLifts 1/1`、`planLiftRide 1/1`、`planNavigation 14/14`。
- 默认 `npm.cmd run build` 在 Rolldown rendering chunks 阶段原生 OOM；`NODE_OPTIONS=--max-old-space-size=4096` 后 `vite build --minify false` 与单文件脚本通过。
- 当前交付单文件：`dist/index.html` 和 `dist/新建模-单文件.html` 各 2,060,246 字节，SHA-256 `07C8A757C65B05C4FEB1A383E01647E90F2AE9BC092B99757C82D93A5565874F`。
- 推送仍被沙箱 DNS 线程错误阻断；`gh` 默认 token 失效，GitHub 连接器只有读权限。新 bundle 已生成并 verify 通过：`D:\CodexOutputs\黑客松\codex-roadshow-atrium-access-7099db4.bundle`。
## roadshow-atrium-access 完成审计补记（15:05）

- 静态/解码浏览器探针已落盘：`D:\CodexOutputs\黑客松\roadshow-atrium-evidence\BROWSER-EVIDENCE-STATIC-1206.md`。分母与读数：静态 DOM `24/29`，解码 hook `9/10`；未通过项分别是 base64 内嵌脚本和压缩后重命名为 `sm` 的 `findWalkRoute`，解码后已直接看到 `if(!nm(...)){let t=sm(...)}` 绕行分支。
- 真实浏览器仍未验证：CDP 9222 连接被拒绝且当前无 Chrome 进程；WebGL 帧、WASD/Space/C、穿门、按 E 跨层、直梯、3D 点店、按钮、总览路线截图均缺浏览器实证。本机装有 Chrome 与 Edge，但 agent 自己启动的浏览器会被工具调用回收，需要用户桌面双击 debug bat 后才能接管。
- 远端状态重新核对（2026-12-06 15:00 左右）：GitHub API `pulls?state=open` 返回 `[]`，`heads/codex/roadshow-atrium-access` 返回 404；本地 bundle `3dff66c` verify 通过。`git push` 报 `Failed to connect to github.com port 443 via 127.0.0.1`；`gh auth status` 报 keyring token invalid（退出码 1）。
- 本轮重跑 `node src/planNavigation.test.mjs`：`14/14` 通过，其中手动跨层 E2E 50.5s；测试分母是该文件的 14 个 node:test 用例，不代表全仓浏览器验收。