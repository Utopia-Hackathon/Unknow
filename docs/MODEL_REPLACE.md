# 旧建模 → 新建模替换说明（2026-12-02，D015 第三步）

> 用户指令：把现有旧建模整体替换为新建模；保留原相机逻辑（可走动、不穿模）；
> 每层加地板与四周围墙；店铺顶面顶到上一层楼板（不留缝不重叠）；分层显示；
> 说明涉及模块、实现方式、新旧接口与字段。

## 1. 入口与文件

| 路径 | 内容 | 状态 |
| --- | --- | --- |
| `/`（`index.html`） | **新建模**主场景（本文件所述） | 新增 |
| `/legacy.html` | 旧演示（搜索/导览/经营看板 + 判读几何） | 原 `index.html` 原样保留 |
| `/plan.html` | 平面几何预览（只看地块，用于核对 SVG 解析） | 新增（10-02 已有） |

## 2. 改动涉及的模块

| 模块 | 作用 | 与旧代码的关系 |
| --- | --- | --- |
| `src/planScene.js`（新，~430 行） | 读 `data/plans/f*/plan.json` 建几何：每层楼板 + 店铺体块 + 围墙 + 天花板；分层显隐 `setPlanLayout`；可行走 `isWalkable`；起步点 `startPointOf` | 替代 `floorView.js` + `building.js` + `backdropShops.js` + `verticals.js` + `shell.js` 的几何职责 |
| `src/planApp.js`（新，~300 行） | 主场景入口：相机（Orbit + PointerLock）、层条、视角切换、走路循环 | **结构照 `src/main.js`**：`init / resize / setViewMode / updateFirstPerson / renderFloorBar / bindUI / animate` 同名同职责 |
| `src/main.js`（旧，未改） | 旧演示逻辑 | 保留给 `/legacy.html`；不再引用新建模 |
| `scripts/plan-svg.mjs` / `plan-align.mjs` | SVG→plan.json、层间对齐 | 10-02 已有，未改 |
| `index.html`（重写） | 新主场景页面 | 旧内容迁到 `legacy.html` |

## 3. 实现方式

### 3.1 数据流

```
data/plans/f<N>/plan.svg   （每层平面矢量，地块多边形）
        │ scripts/plan-svg.mjs（解析 + 标定）
        ▼
data/plans/f<N>/plan.json  （米制：blocks[{id,kind,outer,holes,bbox,centroid}]）
        │ planScene.buildPlanFloors()
        ▼
three 场景：每层 = 楼板(凸包) + 店铺体块(unit) + 围墙(凸包边) + 天花板
```

### 3.2 尺寸契约（用户要求「顶到上一层楼板」）

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `FLOOR_H` | 4.0 m | 层高 |
| `SLAB_T` | 0.3 m | 楼板厚（从本层地面向上） |
| `SHOP_H` | **3.7 m** | = `FLOOR_H - SLAB_T` → 店铺顶面 = 上一层楼板底面，**不留缝、不重叠**（单测锁死） |
| `WALL_T` | 0.4 m | 外墙厚，沿本层凸包外偏 0.2m |
| `EYE_H` | 1.65 m | 第一人称眼高 |

### 3.2b 地板：贴本层轮廓 + 大 void 开洞（2026-12-02 追加）

用户反馈「按平面建模，不要空白这么多」，地板改为：

- **贴本层轮廓**：每层用自己地块的凸包（平滑 + 外扩到包住本层），不再套 8 层总包络——
  否则小楼层会多出一大圈空白地板。
- **大 void 开洞**：`void` 白区按面积二分，`> VOID_HOLE_MIN = 60㎡` 视为中庭/空地 → 楼板与天花板开洞、不可走；
  小块 void 视为走廊 → 铺地板、可走。
- **裙板**：本层地板与统一外壳之间那圈空隙，补一块低 8cm 的暗色板（中庭洞照样开），
  读作「下沉地面」，既不留黑边，也不假装能走。

### 3.3 外壳：一个光滑的整体（2026-12-02 追加）

用户要求「外壳是一个光滑的整体」，所以**不做逐层围墙**：

- **八层共用一个轮廓**：对所有楼层的地块顶点求凸包，再做 2 次 Chaikin 角切平滑，
  并按 0.5% 步长外扩到「刚好包住全部地块」（圆角但不切店铺）；每层楼板、天花板都用这个轮廓。
- **一面连续外墙**：从 0m 到 32m 一次建完，没有每 4m 一道接缝；屋顶盖在顶部（+6cm，避开 8F 店铺顶面的 z-fighting）。
  墙面内表面压进轮廓 5cm，盖住楼板/天花板的边，避免共面亮线。
- **分层靠裁剪面**：看某一层时，把整体墙用 `THREE.Plane` 裁到该层顶面（`renderer.localClippingEnabled = true`），
  墙以上的部分自然消失，效果等同「更高的楼层全隐藏」；屋顶在单层视图隐藏。
- 地面加一块大圆盘，给整体一个落地参照。

### 3.4 分层显示（用户规则）

`setPlanLayout(model, floorId, { firstPerson, all })`：

- **第三人称看某层**：只显示该层（楼板/店铺），整体外壳裁剪到该层顶面；高于该层的一律看不见；
- **第一人称**：同上 + 打开本层天花板（`y + FLOOR_H - 5mm`，与店铺顶面差 5mm，不露缝也不 z-fighting）；
- **全部**：所有层可见 + 完整外壳（墙 0–32m + 屋顶），天花板关闭。

切层（楼层按钮 / 数字键 1–8 / `0`=全部）同步调用，第一人称下切层会把人放到该层起步点。

### 3.5 相机与可行走（保留原逻辑）

- 总览：`OrbitControls`（拖拽旋转、滚轮缩放），与原 `main.js` 相同；
- 第一人称：`PointerLockControls` + WASD，镜头贴地（`y = 层地面 + 1.65`）；
- **防穿模换了判定**：旧 `floorPlan.isOnSlab` → 新 `planScene.isWalkable`：
  1) 必须在本层楼板（凸包）内且离外墙 ≥ margin+0.4m；
  2) 不能落在任何 `unit` 地块内，且离其边界 ≥ margin（0.4m）；
  3) 分轴试探，撞墙/撞店铺时沿墙滑（与原 `updateFirstPerson` 一致）。

### 3.6 踩过的坑（写进代码注释）

- `ExtrudeGeometry` 挤沿 +z，`rotateX(-π/2)` 后 `(x,y,z)→(x,z,-y)`：形状坐标**必须直接用 plan 的 (x,y)**，
  再取反就会与 hull/围墙互为镜像（表现为「店铺跑到墙外」）。
- 楼板/天花板的 hull 存的是世界坐标 `(x, -plan.y)`，构造 Shape 时要 `-worldZ` 换回 plan 的 y。
- 屋顶与 8F 店铺顶面同高会 z-fighting（屋顶上出现紫/灰斑块）→ 屋顶抬 6cm。
- 楼板边与整体墙内表面共面会每 4m 一道亮线 → 墙内表面压进轮廓 5cm。

## 4. 新旧接口与字段对照（适配清单）

| 旧接口 / 字段 | 新接口 / 字段 | 说明 |
| --- | --- | --- |
| `building.LEVELS[]`（8 层，`y = (n-6)*4`） | `planScene.floors[]`（`index`、`y = index*4`，f1 起） | 楼层基准改为 f1 = 0 |
| `building.REGISTRATION`（逐层平移） | `data/plans/CALIBRATION.json`（层间对齐 dx/dz） | 判读坐标已退役 |
| `floorLayouts.f*.outline` | `plan.json` 全部 `blocks.outer` 的凸包 | 楼板轮廓 = 凸包（**中庭未开洞**，见 §5） |
| `floorLayouts.f*.shops[]`（判读铺位） | `plan.json` `blocks[kind=unit]` | 店铺 = unit 地块，直接挤出 |
| `floorLayouts.f*.atrium` / `islands` | 暂无 | void 里没有区分中庭/走廊，暂按平地板处理 |
| `VERTICAL_CORES`（扶梯/电梯） | 暂无 | 新平面里没有垂直核语义，等命名阶段补 |
| `floorView.setFloor(id)` / `getFloorTop(id)` | `setPlanLayout(model, id, {firstPerson})` / `f.y` | 显隐语义改为「只留当前层」 |
| `floorPlan.isOnSlab(x,z,floor)` | `planScene.isWalkable(model, floor, x, z, margin)` | 判定依据从轮廓/中庭改为凸包 − 店铺 |
| `storeMeshes`（点位体块，可点击） | 暂无 | 点位落位要等命名（D015 第 4 步）后才接回 |
| `textureManifest`（门头贴图） | 未接 | 店铺体块暂无贴图，等店铺图到位 |
| `guide.js`（路径高亮/导览） | 未接 | 依赖旧判读坐标，重建后需按新平面重算 |
| `dashboard` / 搜索 | 保留在 `/legacy.html` | 未迁移 |

## 5. 已知限制（明确记录，不藏）

1. **中庭/走廊靠面积阈值区分**：`void` 原数据不区分两类，现按 `>60㎡ = 开洞` 处理；
   阈值是经验值（f1 开 10 洞、f2 开 3 洞、f4 开 4 洞），要更准需给 void 加语义（`kind: 'atrium'`）。
2. **楼板轮廓用凸包**：比实际平面略大（凹进去的部分被填平），换来的是一块连续地板 + 一圈闭合外墙。
3. **层间高 4m 全楼统一**：`FLOOR_H` 是常量，实际首层可能更高；改一个常量即可。
4. **店铺体块无门面朝向**：现在只有体块，没有门脸/贴图；命名阶段再按 `face` 处理。
5. **旧功能未迁移**：搜索、导览、经营看板、点位点击仍在 `/legacy.html`；迁移需等命名完成。
6. **碰撞是 2D 多边形判定**：没有台阶/坡度；电梯扶梯未建（垂直核数据缺失）。

## 6. 验证

- 单测：`src/planScene.test.mjs` 7 条（尺寸契约、坐标映射、凸包、可行走、起步点、分层可见性）；
  全量 `node --test src/*.test.mjs src/engine/__tests__/*.test.mjs` = **112/112**；
- 浏览器（1440×900，硬件加速）：`/` 加载 8 层；第三人称 F4 只显示 F4（其余 `visible=false`）；
  第一人称 F4 天花板可见；朝店铺走 3s 未进入任何店铺多边形；切 F6 后 F4 隐藏、F6 天花板打开；控制台 0 error。
- 截图：`docs/evidence/plan-replace-1202/`。
