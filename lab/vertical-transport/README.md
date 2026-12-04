# 正弘城 7F–8F 跨层导航样板

样板从 7F 走廊出发，可选择 8F 太二酸菜鱼或南京大牌档，经楼梯、上行扶梯或直梯到店。场景使用仓库的 7F/8F 平面、楼层对齐量和 8F 门面标注。新建的楼梯间、扶梯开口和直梯井道是**可乘样板的近似布置**。真实梯口、开孔和井道仍需图纸或实地资料确认。

## 启动

在仓库根目录执行：

```powershell
npm ci
node node_modules/vite/bin/vite.js build --config lab/vertical-transport/vite.config.mjs
node node_modules/vite/bin/vite.js preview --config lab/vertical-transport/vite.config.mjs --host 127.0.0.1 --port 4179
```

浏览器打开 [http://127.0.0.1:4179/](http://127.0.0.1:4179/)。首次打开是两层剖视。点「开始跟随」看第一人称路线；点「查看路线，手动走」会保留路线并把走动交给用户。WASD 移动，拖动鼠标转头，E 呼梯或在轿厢内选另一层。Esc 取消当前导览；乘扶梯或处在直梯运行中时，先到安全平台再交回控制。

楼梯和直梯支持返回 7F。扶梯样板只有上行方向。路径、门口站位使用自己的楼层坐标；与旧页的 `stores.json` 示意位置无关。太二和南京大牌档使用现有 8F 样板中的门面边，站在门口外的走廊。

## 与首页导览衔接

为 [#147](https://github.com/Utopia-Hackathon/Unknow/issues/147) 保留的接口在 `layout.mjs` 的 `connections(floorY, lift)`。返回连接 ID、名称、方向、预计通行秒数、当前状态，以及带楼层 ID 和足底 `[x,y,z]` 的两端站位。X/Z 使用 `x = px + dx, z = -py - dz`，Y 是楼板上表面。当前站位只属于样板，现场核实后再由首页导览负责人登记到正式图里。

样板里各梯段的占地与上层开孔来自同一份几何数据。普通走廊和店门使用原模型的墙、店铺、中庭判定，再减去样板构件的占地。楼梯、扶梯和直梯提供各自的足底标高，自动和手动操作都走同一套小步碰撞。直梯厅门只对已平层且完全开门的轿厢开放。

## 验证

```powershell
node --test lab/vertical-transport/transport.test.mjs
```

验收包括共同起点的 6 条到店路线、手动楼梯返回、直梯上下行、关闭厅门阻挡、中途取消、改选店铺及掉帧恢复。生产预览在 `?debug=1` 下提供只读的 `__verticalLab.snapshot()`，用于读取支撑面、镜头、运行状态和帧时间。

浏览器回归脚本使用 Playwright 和本机 Chrome。可将 `LAB_PLAYWRIGHT` 指向已有的 Playwright 包目录，然后运行 `node lab/vertical-transport/verify-browser.mjs <D盘验收输出目录>`。脚本直接加载生产构建，记录 GPU、运行轨迹、帧率、报错和截图。
