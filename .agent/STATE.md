# 当前状态

- 任务：接手 B（李姝怡）的 Issue #142，收口当前 Demo 模型的 s02/s10 entrance。
- 分支：`codex/b142-entrance-model-fit`。
- 本地首提交：`fe710d5`。
- 目标 PR：[#185](https://github.com/Utopia-Hackathon/Unknow/pull/185)，Draft。

## 已完成

- s02 保持门店点 `[15,0]`，entrance 校正为 `[15,3.25]`；模型门脸外 1.50m。
- s10 保持门店点 `[-13,0]`，entrance 校正为 `[-4.5,0]`；模型门脸外 1.50m。
- `KNOWN_ENTRANCE_DEFECTS` 清空，正式数据 13/13 entrance 合规。
- `node --test` 167/167；stores 结构 161 条；引擎契约 `20 PASS / 0 FAIL / 0 WARN`；`npm run build` 通过。
- Chrome 实测太二搜索后落到门脸正面；CGV 门店卡可搜索且无控制台错误，但 f6 平面无命名块，仍显示“数据待补”。
- 截图、浏览器日志和 PR 正文留底：`D:\CodexOutputs\黑客松\b142-evidence\`。

## 边界

- 两店 `verified` 仍为 `public`，现场米制门口朝向没有核实，不把模型推导值当实测值。
- CGV 的完整搜索导航仍依赖 `data/plans/f6/names.json` 补 CGV 命名块与平面门点。
- PR 明确 `Refs #142`，不自动关闭 Issue；若维护者要求 entrance 只承载现场真值，#142 应继续追证。

## 下一步

- PR #185 四项 GitHub CI 已全绿，等待负责人评审。
- 若合入，重新构建并按最终候选包流程替换路演静态包。
