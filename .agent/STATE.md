# 当前状态

- 任务：2026-12-06 23:59 截止前的路演版收尾。
- 主集成分支：`codex/roadshow-final-1206`，HEAD `d22d40953e`。
- Draft PR：[#189](https://github.com/Utopia-Hackathon/Unknow/pull/189)，基线 main `3cea22f716`。
- 不直接改/合 main。

## 已完成

- 手控跨层导航主链路：搜索目标后从 1F 模型入口逐段按 `E` 乘扶梯到 F8 店门口；总览保留路线且不移动手动机位。
- 模型 preview 扶梯 nearby 回退修复。
- 数据驱动门面贴图接入：6 张确认真实映射覆盖 F1/F2/F7/F8；缺图回退文字招牌。
- 验证：导航 13/13、贴图 6/6、场景 14/14、`npm run build` PASS。
- Git Data API 重建远端分支，远端 HEAD `d22d40953e`，本地/远端 HEAD tree `8657278ed8` 零分叉，未改 main。
- Draft PR #189 已创建，含已知边界与复跑命令。

## 未完成 / 阻塞

- 浏览器全链路截图证据未跑：沙箱内 Chrome spawn 后 mojo 通道被拒、进程自我退出；Playwright 为 `spawn EPERM`。已留 `D:\CodexOutputs\黑客松\start-debug-chrome.bat`，用户桌面启动后可经 CDP 9222 复跑。
- F8 20 家中 18 家路线可到门口；2 家缺平面门口点。
- F3-F6 命名块/贴图素材仍缺，当前贴图覆盖 4/8 层。
- CGV 完整搜索到门口仍依赖 F6 命名块，不因本 PR 声称完成。

## 下一步

1. PR #189 CI 结果核验。
2. 用户可启动 Chrome 后跑 `node scripts/check-roadshow-final.cjs` 补截图/JSON 证据。
3. 评审合入前不在 main 操作；需要回滚时直接关闭/Revert #189，分支为独立提交链。
