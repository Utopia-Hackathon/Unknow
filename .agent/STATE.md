# 当前状态

- 任务：12 月 6 日提交候选的漫游、扶梯与 F8 门面修复。
- 分支：`codex/roadshow-walk-and-escalators-integrated`。
- 本地提交：`3ad5378`，其文件树与已验收提交 `aa64eea` 相同。
- 目标 PR：[#180](https://github.com/Utopia-Hackathon/Unknow/pull/180)，Draft，未合并。

## 已完成

- 8 层第一人称支持左键拖动转头、WASD/方向键移动；Pointer Lock 不可用时仍可拖拽。
- 新增“回到中庭机位”。
- 第一人称起步朝向本层主中庭，F8 首屏能看到中庭和 `f6→f8`、`f7→f8` 扶梯。
- F8 所有已命名且临公共走廊的店铺生成文字门面；三处已核来源使用现场门头照片。
- 全量 Node 测试 167/167 通过，`npm run build` 通过。
- Chrome 独立 HTML 实测 8/8 层移动和转头、F8 扶梯显示、三张照片离线加载，页面错误与外部请求均为 0。

## 边界

- 当前是路演级模型演示：模型走廊、模型候选门面与模型拟合扶梯。
- 真实入口坐标、真实门洞和 F1–F5 的 154 条仅名录店铺尚未完成，不能宣称任意真实大门到任意店铺。
- 不把未核实的品牌照片随机映射到铺位；该边界对应 Issue #148。

## 下一步

- 本地分支已重放到远端最新提交 `b5e9a90` 之上，可 fast-forward 更新 PR #180。
- 远端推送因自动审批服务额度限制被拦截，待审批恢复后执行：
  `git push origin HEAD:refs/heads/codex/roadshow-walk-and-escalators`
- 推送后更新 PR #180 正文中的测试数与本轮验收读数，等待用户评审合并；代理不直接合 `main`。
