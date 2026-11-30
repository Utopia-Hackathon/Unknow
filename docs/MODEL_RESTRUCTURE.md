# 场景模型重整方案（#102 / #106 / #107 输入稿）

版本：v0.1（C 拟，2026-11-30）
基准：main `7600fc0`（PR #112 后）；本文件**只定结构，不改代码**，`src/` 本次零改动。
性质：C 侧技术方案，供队长签 D014、A 回写 D011/D013/CONTRACTS/ACCEPTANCE 时对照。

> 一句话：现在的模型是「三层共用一块楼板 + 一圈等分槽位 + 一面只砌了两堵墙的盒子」，
> 而需求要的是「多体块封闭建筑 + 八层各自的轮廓/走廊/铺位 + 从入口走进去」。
> 重整的核心不是加几何，是先把**数据真源**收敛成一套，再让几何只做「照数据建」。

---

## 1. 同步结论（2026-11-30 11:00）

| 项 | 状态 |
| --- | --- |
| main | `7600fc0`（本地 main 已快进，与 origin 一致） |
| 开放 PR | 仅 #111（贴图槽位到位率检查，C，待 A 合） |
| 与模型直接相关的开放 issue | #102 整栋楼完整化、#106 分层平面图、#107 首批任务分发、#101 跨层导航（依赖 #102） |
| 决策 | **D014 待队长签**（背景铺位可贴图 + 外壳改封闭 + 1–5F 建楼板）。未签前 C 不得按 #102 施工 |
| 已到货输入 | 8 张门头 webp（manifest 9/10 到位，s04 缺）；1F 正交图两张；`floorLayouts.js` 八层判读（PR #105 已合） |
| 仍缺输入 | 2–8F 正交图；`field-1129/bg/`、`f5/` 素材（B 未推）；多体块的平面对照依据 |
| 用户禁令 | 11-28 23:49「暂不动建筑模型」**仍有效**。本方案就是建筑模型的重整，**开工需用户明确解禁** |

---

## 2. 现有模型盘点（按数据流自上而下）

| 层 | 文件 | 现状定义 | 实测事实（main `7600fc0`） | 问题 |
| --- | --- | --- | --- | --- |
| 外壳 | `shell.js` | 单一长方体 `OUTER_W=56 / OUTER_D=52`；只建 −x、−z 两面墙；屋顶盖 −z 半边；`BASE_Y=-20`，顶到 y=12 | 两面透空、半屋顶；注释写「楼板约 47×43」 | 与 #102 指令①②、A13-1/2 直接冲突 |
| 运行时平面 | `floorPlan.js` | `OUTLINE` 14 点、`ATRIUM` 椭圆 (5,−8) 8×6、`VERTICALS` 5 扶梯 + 3 电梯、`BACKDROP` 62 个店名、`CORRIDOR_INSET=6.2` | 外接盒 **48×56**；三层共用；扶梯 (0,−10) 落在中庭洞内；`ringSlots(26)` 面宽 1.76–7.26m；`BACKDROP` 62 个店名里 **14 个对不上 `floorLayouts`** | 「三层外形基本一致」已被判读推翻；等分槽位产生 1.76m 的窄条，不像真实铺位；同一块导览牌两次判读店名不一致 |
| 静态布局 | `floorLayouts.js` | f1–f8 各自 `outline / atrium / verticals / shops{name,unit,x,z,w,d,face}` | **224 店 / 81 垂直交通**；每层轮廓 40–45×21–35；**仅 `preview-floor-layout.mjs` 引用，运行时不读** | 与运行时 `floorPlan` 是两套互相矛盾的「平面真源」；店铺是中心点 + 宽深，无闭合多边形、无走廊 |
| 楼层表 | `mockData.FLOORS`、`stores.json.floors` | f6/f7/f8，y=0/4/8；缺 y 时按 `(level−6)×4` 推 | `check-stores.mjs` 强制 `floor ∈ f6–f8` | 无法表达「场景有 8 层、但只有 6–8F 是可选点位层」；两处楼层表重复 |
| 楼板 | `floorView.js` | 按楼层表各建一块共用 `slabGeo`（OUTLINE 挖 ATRIUM） | 全部楼层同一外形、同一中庭位置 | 每层轮廓/中庭实际不同 |
| 铺位单元 | `storefront.js` | `createShopUnit({poly, face, rotY, …})` 挤出棱柱 + 招牌 + 门脸 + 吊牌 | 每单元 4 个 mesh + 2 张 512×128 Canvas 纹理 | 几何本身已支持任意多边形，**问题在喂给它的 poly 是等分槽位**；224 店照此建纹理数量会爆 |
| 铺位摆放 | `main.js buildShops()` | 每层 `ringSlots(26)`；点位吸附（mock）或 `makeSlotAt`（实测）；背景均匀抽 ≤12；其余填墙 | mock 吸附路径已无实际用途（`stores.json` 在库，恒走 file 路径） | 等分逻辑放错了层（应在数据层） |
| 垂直交通 | `backgroundShops.js` | **只有** `buildVerticals()`，读共用 `VERTICALS` | 文件名叫背景铺位，**没有任何背景铺位代码** | 名实不符；扶梯只在单层当装饰，不跨层 |
| 贴图 | `textureManifest.js`、`texturePipeline.js`、`vite.config.js` | 10 个点位槽位；构建期扫 `field-1129/` 生成到货清单 | `readdirSync` **非递归**；`bg/`、`f5/` 均不存在 | 子目录素材永远扫不到；背景贴图无通道 |
| 导航 | `guide.js` | 同层 L 形；跨层在 `from` 原地插入垂直节点 | 垂直段不对应任何真实扶梯 | #101「入口 → 扶梯 → 跨层」无落点 |
| 行走判定 | `floorPlan.isOnSlab` + `main.js` | 全局单层轮廓判定；第一人称 y 钉在当前层 | — | 多层、岛台、停车区无法区分 |
| 文档口径 | CONTRACTS §二 | 原点 = 外轮廓几何中心，中庭 (6,−4) 8.6×6.2 | 运行时中庭 (5,−8) 8×6 | **同一栋楼，中庭位置在文档与代码里差 4m** |

### 2.1 三套坐标口径互相打架（实测）

| 口径 | 出处 | 轮廓 | 中庭 |
| --- | --- | --- | --- |
| 契约（B 记坐标用） | `CONTRACTS.md` §二 | `x∈[−22,25] z∈[−21,22]` | (6,−4) 8.6×6.2 |
| 运行时（几何实际用） | `floorPlan.js` | 48×56 | (5,−8) 8×6 |
| 判读（PR #105，未接线） | `floorLayouts.js` | 每层 40–45×21–35 | (5…8, −2…−5) |

后果（脚本实测，见 §7 复现）：10 个点位中 **s01 巴奴、s05 胖哥俩、s09 犇小喜** 落在本层判读轮廓**之外**，却因运行时楼板偏大而通过 `isOnSlab`。也就是说**现在的楼板比真实楼板大了一圈**，点位「站得住」是假象；一旦把真实轮廓接上，这 3 个点会被 `main.js` 跳过并 `console.warn`。
另：判读数据里 22 家店落在本层中庭椭圆内——1F 的 5 家（Rolex/Tory Burch/SKII/迪奥/B&C）是真实岛台，其余是斜拍判读误差，等 #106 正交图校正。

---

## 3. 最新需求与依据

| 需求 | 来源 | 落到模型上的含义 |
| --- | --- | --- |
| 建筑是多体块拼接，不是一块 | #102 指令①（队长现场） | 需要「体量块」实体：各自平面轮廓 + 起止层高 |
| 不剖切：四面墙闭合 + 全顶 + 入口进入 | #102 指令②、D014 §3、A13-1/2/4 | 外壳数据化；剖切降为默认关闭的开关；需要「入口」实体 |
| 1–5F 照实建，真实招牌优先，禁止编品牌 | #102 指令③、#107、A13-5 | 场景层扩到 f1–f8，但**只有背景铺位**，楼层选择器仍只列 6–8F |
| 每店闭合区域 + 走廊 + 垂直交通 | #106 | 布局 schema 升级：`polygon`、`corridors`、跨层 `vertical cores` |
| 背景铺位：有体块、有贴图、不可点击、不进 stores.json | #107 关键口径、D014 §1/§2 | 独立实体类型 + 独立贴图通道 |
| 从入口跨层到店 | #101（D007 §5） | 入口是合法导航起点；垂直段走真实扶梯/电梯 |
| 3F/4F 左侧是停车楼 | PR #105 判读 | 「区域」与「铺位」是两种实体，不能当店建 |
| 帧率不得回退 | #19、#102 验收 | 224 店必须按层剔除 + 合并几何 + 共享材质 |

---

## 4. 重整后的模型结构

原则：**数据层是唯一真源，几何层只建不存，接口层只读。** 自上而下五层：

```
接口层   main.js            楼层按钮(仅 6–8F) | enterBuilding() | 第一人称(按层判定) | setCutaway()
导航层   guide.js           fromEntrance(to) | 跨层经垂直核 | 沿走廊折线
几何层   shell.js           多体块封闭外壳 + 入口门洞
         floorView.js       逐层楼板(各自轮廓/中庭/岛台)
         shopUnit.js        任意多边形铺位单元(point | backdrop | filler)
         backdropShops.js   按布局铺一层：点位 / 背景 / 填充(合并) / 停车区
         verticals.js       扶梯/电梯/坡道，跨层
数据层   building.js   [新] 层表 LEVELS / 体量 MASSING / 入口 ENTRANCES / 垂直核 VERTICAL_CORES
         floorLayouts.js   每层 outline / atrium / islands / corridors / shops(polygon) / zones / registration
         stores.json       10 个契约点位（B 域，结构不变）
         bgManifest.js[新] 背景铺位贴图映射
贴图层   textureManifest.js 点位通道 field-1129/*.webp（不变）
         texturePipeline.js + vite.config.js  新增背景通道 field-1129/bg/
```

### 4.1 数据层（唯一真源）

**`src/building.js`（新增，纯数据，不 import three）**

```js
export const DATUM = { origin: '契约原点（6–8F 楼层外轮廓几何中心）', atriumAxis: [6, -4], xEast: true, zSouth: true };
export const LEVELS = [           // 场景层，8 层全有
  { id: 'f1', level: 1, y: -20, selectable: false, kind: 'retail' },
  // f2–f5 同上；1F 层高是否为 4m 待核，未知先沿用 FLOOR_H
  { id: 'f6', level: 6, y: 0,   selectable: true,  kind: 'retail' },
  { id: 'f7', level: 7, y: 4,   selectable: true,  kind: 'retail' },
  { id: 'f8', level: 8, y: 8,   selectable: true,  kind: 'retail' },
];
export const MASSING = [         // 体量块：平面轮廓 + 起止层（来源须写明）
  { id: 'podium', footprint: [[x, z], ...], baseLevel: 1, topLevel: 8, facade: 'stone-glass', source: '…' },
  { id: 'tower-a', footprint: [...], baseLevel: 1, topLevel: 30, facade: 'glass-tower', source: '…' },
];
export const ENTRANCES = [       // 入口：导航起点 + 门洞几何
  { id: 'main-south', floor: 'f1', x: 0, z: 17, facing: 'n', label: '主入口（科源路）', source: '1F 正交图' },
];
export const VERTICAL_CORES = [ // 垂直核：跨层连通节点，导航与几何共用
  { id: 'esc-1', type: 'escalator', x: 9, z: -5, floors: ['f1','f2', …], label: '扶梯' },
];
```

- **`selectable`** 区分「场景层」与「点位层」：楼层按钮只渲染 `selectable=true` 的层（A13「选择器仍只列 6–8F」），但 `setFloor('f1')` 合法——入口进入、跨层导航、第一人称都要切到 1–5F。
- **`VERTICAL_CORES`** 取代每层各自为政的 `verticals`：同一个扶梯在 8 层是同一根轴线。`floorLayouts.verticals` 保留为判读原始记录，接线时按位置归并到 core（归并规则：同类型、同 x/z ±2m）。
- **`MASSING` 的 `source` 必填**：体量块不能凭印象画。目前可用依据只有 `official/building-1~6.jpg`（第三方实景，仅作外观依据，D013 §2）与小程序 3D 图截图（A 提供）。**依据不足前，先用 1F 判读轮廓挤出单一裙房体块**，体块拆分待对照图到位。

**`src/floorLayouts.js`（保留，schema 按 #106 升级）**

```js
f8: {
  name, source,
  registration: { dx: 0, dz: 0, scale: 1 },   // 判读坐标 → 世界坐标；正交图到位后按比例尺+中庭对齐重算
  outline: [[x, z], ...],
  atrium: { cx, cz, rx, rz } | [[x, z], ...],
  islands: [{ name: '中央岛台', polygon: [[x, z], ...] }],   // 1F 岛台：中庭里的可站板块
  corridors: [{ points: [[x, z], ...], width: 4, loop: false }],  // #106 要素 4
  verticals: [{ type, x, z, label, core: 'esc-1' }],          // core 接线时填
  shops: [{ name, unit, polygon | { x, z, w, d }, face, kind: 'shop', evidence: 'guide' | 'ortho' | 'photo', photo: 'bg/f5-garmin.webp' | null }],
  zones: [{ type: 'parking', polygon }],                        // 3F/4F 停车楼：不是店
  note,
}
```

- `polygon` 优先；#106 交图前允许 `{x, z, w, d}` 过渡，但该层整体标 `evidence: 'guide'`，表示「拓扑示意」。
- `evidence` 三值：`guide`（斜拍导览牌判读）/ `ortho`（正交图校准，目前仅 f1）/ `photo`（现场照佐证店名）。
- 3F/4F 的「L3 同层停车场」从 `shops` 移到 `zones`。
- `corridors` 现在为空数组，留接口；到位后是第一人称行走面与导航折线的来源。

**`src/bgManifest.js`（新增，仿 `textureManifest.js`）**

```js
export const BG_TEXTURES = {
  'f5:佳明 GARMIN': { file: 'field-1129/bg/f5-garmin.webp', source: '现场 2026-11-29', unit: 'L5-S03' },
  'f6:點都德':      { file: 'field-1129/bg/f6-diandude.webp', source: '现场 2026-11-29', unit: null },
};
```

- key 用「楼层:店名」，与 `floorLayouts.shops[].name` 对应；**不含 `s01–s10`**（点位走 `textureManifest`）。
- 56 张里的 48 张背景图登记在此；`check-texture-slots.mjs` 扩展检查。
- **目录约定统一为 `field-1129/bg/<floor>-<brand>.webp`**（D014 §2）。#10 评论里的 `field-1129/f5/` 口径作废，两套目录会逼管线写两条路径。

**`data/stores.json`**：结构不变。`floors` 仍只列 f6–f8（它是「点位层」表，不是场景层表）；`floor` 字段规则不变。

### 4.2 几何层

| 文件 | 变化 | 要点 |
| --- | --- | --- |
| `shell.js` | **重写** | 读 `MASSING`：每体块按 `footprint` 挤出 `topLevel−baseLevel` 高的棱柱，四面墙 + 全顶 + 女儿墙；按 `ENTRANCES` 在对应墙上开门洞 + 门厅；保留 `setRoofVisible / setDetailLevel`；**新增 `setCutaway(on)`**：用两个裁剪平面按相机方位剖切朝向相机的两面（D013 的娃娃屋效果，降为调试开关，默认 `false`） |
| `floorView.js` | 改 | 读 `LEVELS` + `floorLayouts[id]`：每层自己的楼板几何（`outline` 挖 `atrium`，再补 `islands`）；`setFloor` 接受任意场景层；按层分组，封闭外壳内只渲染当前层 |
| `storefront.js` → `shopUnit.js` | 改名 + 改 | `createShopUnit({ poly, face, height, kind })`：`poly` 任意多边形，`face` 可由「朝走廊的那条边」自动推导；`height` 可变（CGV 大跨层）；**只有 `kind:'point'` 挂 `storeId` / 角标 / `setVisual` / `setHighlight`**；`backdrop` 与 `filler` 不挂 `storeId`——`main.js:487` 的 `stores.find` 天然返回空，不可点击零成本成立 |
| `backdropShops.js` | **新增**（替换名不副实的 `backgroundShops.js`） | `buildFloorShops(layout, { points, bg })`：① 点位：位置与 `entrance` 用 `stores.json` 原值（不改写），footprint 取布局中同名/同铺位号的 `polygon`，取不到则以 `(x,z)` 为中心按最近单元的宽深生成；② 背景：读 `shops` 建体块，有 `bgManifest` 贴图、否则文字牌，无照片也无导览牌的**不建**；③ 填充：剩余临走廊边合并成**一块**几何、一种材质；④ 停车区：灰面 + 车位线，无招牌 |
| `verticals.js` | **新增**（从 `backgroundShops.js` 拆出） | 按 `VERTICAL_CORES` 建跨层扶梯/电梯厅/坡道/楼梯；扶梯有真实倾角，供 A13-4 相机 ride 与 #101 垂直段使用 |

### 4.3 贴图层

- `texturePipeline.js`：新增 `backgroundUrl(key)`，读构建期注入的 `__BG_TEXTURE_FILES__`；`loadBackdrop(key)` 返回与 `loadStorefront` 同构的结果。
- `vite.config.js`：`listFieldTextures()` 改为分别扫 `field-1129/`（顶层）与 `field-1129/bg/`，两份清单分开注入。
- `textureManifest.js`、`imageFormat.js`、`cropToAspect`：不变。

### 4.4 导航层

- `guide.js`：`buildWaypoints` 跨层改为 `from → 最近垂直核(当前层) → 沿核上升 → 同核(目标层) → to`；新增 `fromEntrance(toId)`，起点取 `ENTRANCES[0]`；同层路径在 `corridors` 为空时保持 L 形，到位后沿走廊折线。**不做 A\***（#101 明确不在范围）。
- `main.js`：`updateFirstPerson` 用 `isOnSlab(x, z, floorId)`；`renderFloorBar` 只渲染 `selectable` 层；新增 `enterBuilding()`：相机沿「入口 → 大堂 → 扶梯」连续路径进入（A13-4「不切层不传送」）。

### 4.5 接口契约（CONTRACTS §四 增补）

```js
setFloor(floorId)              // 扩：接受 f1–f8 任意场景层；按钮仍只列 6–8F
setCutaway(on)                 // 新：剖切开关，默认 false
enterBuilding()                // 新：从入口连续进入，返回是否成功
guideFromEntrance(storeId)     // 新：#101，入口 → 跨层 → 店
```

`highlightStore / flyToStore / setStoreVisual / setViewMode` 签名不变。

---

## 5. 调整清单与依据

### 5.1 新增

| 项 | 位置 | 依据 |
| --- | --- | --- |
| 层表 `LEVELS`（含 `selectable`） | `building.js` | #102 指令③要 1–5F 楼板；A13「选择器仍只列 6–8F」→ 场景层与点位层必须拆开 |
| 体量 `MASSING` | `building.js` | #102 指令①「多个高低错落的体块连接」；`official/building-1.jpg` 可见双塔 + 裙房 + 低翼 |
| 入口 `ENTRANCES` | `building.js` | #102 指令②、#101 P0、A13-4；门位依 1F 正交图「南侧中部（星巴克/Fenty 之间）」 |
| 垂直核 `VERTICAL_CORES` | `building.js` | D007 §5「扶梯/电梯作连接边」；现 `guide.js` 垂直段在原地上升，无实体 |
| 走廊 `corridors` | `floorLayouts.js` | #106 要素 4（用户特别点名）；现数据完全没有 |
| 岛台 `islands` | `floorLayouts.js` | PR #110：Rolex/Tory Burch/SKII/迪奥 在中庭岛台；现 `isOnSlab` 把整个中庭判为不可站 |
| 区域 `zones`（停车楼） | `floorLayouts.js` | PR #105：3F/4F 左侧是同层停车楼，不是铺位 |
| 背景铺位贴图通道 | `bgManifest.js`、`texturePipeline.js`、`vite.config.js` | D014 §2、#107 D1（按目录分流，不查点位清单） |
| `backdropShops.js` | `src/` | #107 C3 前置 2：现有代码**没有任何背景铺位生成逻辑** |
| `verticals.js` | `src/` | 跨层扶梯几何；现只在单层当装饰 |
| `setCutaway` / `enterBuilding` | `shell.js`、`main.js` | D014 §3、A13-4 |

### 5.2 修改

| 项 | 改法 | 依据 |
| --- | --- | --- |
| 坐标口径统一 | 世界系 = 契约系（x 东 z 南，中庭轴线 (6,−4)）；`floorLayouts` 每层加 `registration` 变换到世界系；运行时 `ATRIUM` 改读数据 | 三套口径打架（§2.1）；10 点位与 A08–A11 证据都在契约系，B 实测尚未开始，此刻统一代价最低 |
| `shell.js` | 单盒两面墙 → `MASSING` 驱动的封闭多体块 | #102 指令①②、A13-1/2/3 |
| `floorView.js` | 共用一个 `slabGeo` → 每层各自几何 | PR #105「每层轮廓都不同」；A11 不得出现空白楼层 |
| `floorPlan.js` | 从「常量 + 工具」收缩为**纯几何工具**，全部函数加 `floorId` 参数：`isOnSlab(x,z,floorId,m)`、`pointInPolygon`、`polygonArea`、`unitPolygon(shop)` | 数据搬到数据层；行走判定要按层 |
| `storefront.js` → `shopUnit.js` | 接受任意 `poly`；加 `kind`、可变 `height`；背景/填充不带交互件 | CGV 10×14m 大块、斜边铺位；A13-5 不可点击 |
| `main.js buildShops()` | 删等分与吸附逻辑，改调 `backdropShops.buildFloorShops` | 摆放逻辑下沉；mock 吸附路径已无用途 |
| `guide.js` | 垂直段绑 `VERTICAL_CORES`；新增 `fromEntrance` | D007 §5、#101 |
| `mockData.js` | 删 `FLOORS / STORES`，楼层改读 `LEVELS`；保留 `CATALOG_NO_COORDS` 与 `loadStores` | 两处楼层表重复；`stores.json` 已在库 |
| `floorLayouts.js` | `shops` 支持 `polygon`，加 `evidence / photo / islands / corridors / zones / registration` | #106 |
| 帧率策略 | 封闭外壳内只渲染当前层；填充墙合并；背景单元共享 2–3 种材质、文字牌用合并贴图 | 224 店 × 2 张 Canvas 纹理会爆；#19 要求 ≥30fps 不得回退 |
| `floorPlan.test.mjs` | 按 `floorId` 版重写（A 写的复核测试，改前知会） | 函数签名变化；A08–A10 的几何断言要跟着迁 |

### 5.3 删除

| 项 | 位置 | 依据 |
| --- | --- | --- |
| `OUTLINE / ATRIUM / VERTICALS / CORRIDOR_INSET / PLAN_SOURCE` | `floorPlan.js` | 被 `floorLayouts` + `VERTICAL_CORES` 取代 |
| `BACKDROP` | `floorPlan.js` | 62 名中 48 个与 `floorLayouts` 重合，以 `floorLayouts` 为准；**14 个对不上的不能直接丢**，需 A 对导览牌裁决去留（见 §9-8） |
| `sampleRing / ringSlots / nearestSlot / makeSlotAt` | `floorPlan.js` | 等分槽位是「不像」的直接原因（面宽 1.76–7.26m）；由 `unitPolygon` 取代 |
| `backgroundShops.js` | `src/` | 名实不符；拆为 `backdropShops.js` + `verticals.js` |
| mock 吸附分支（`snapToSlots`） | `main.js` | `dataSource === 'mock'` 在生产恒为 false |
| `SLOT_COUNT / SLOT_DEPTH / MAX_BACKDROP / BACKDROP_COLORS` | `main.js` | 随等分逻辑一并删除 |
| `field-1129/f5/` 目录口径 | #10 评论、D014 冲突处 | 与 D014 的 `bg/` 二选一，统一 `bg/` |

### 5.4 保持不变

`data/stores.json` 结构、`textureManifest.js`、`imageFormat.js`、`search.js`、`perf.js`、`dashboard.js`、`advisor.js`、`src/engine/`、`check-stores.mjs` 的 `floor ∈ f6–f8` 规则（它守的是点位层，仍正确）。

---

## 6. 文档同步清单（A 域，C 只列不写）

| 文档 | 需要同步的点 |
| --- | --- |
| `DECISIONS.md` | D014 签字；D011 §1（内部只建 6–8F）与 §3（不贴图）标「被 D014 替代」；D013 §1 标「被 D014 §3 替代」；新增一条登记「坐标口径统一到契约系」 |
| `CONTRACTS.md` §二 | 中庭轴线由 (6,−4) 8.6×6.2 改为「以 `floorLayouts[f].atrium` 为准」；补一句「场景层 8 层，点位层 6–8F」 |
| `CONTRACTS.md` §四 | 补 `setCutaway / enterBuilding / guideFromEntrance` |
| `ACCEPTANCE.md` | A11 保留为历史通过行（已写）；A13 生效前提改为「D014 已签 + 本方案 P0 落地」；**A01–A10 的证据基于旧几何，重整后须重跑，不得沿用** |
| `MODELING_ASSETS.md` | D008 写的输出路径 `public/textures/storefront/` 与实际 `field-1129/` 不一致；「点位表 9 个」是 D012 前的旧表 |
| `PROJECT_PLAN.md` | 「本期不做：全楼层建模」与 F01-01「给定 6–8 楼场景」需按 #102 改口径 |
| `README.md` | 「项目结构：当前仅有文档，无业务代码」已过时 |

---

## 7. 复现方式（§2.1 的数字）

```bash
node -e "
import('/home/wuqi/code/3DMap/src/floorPlan.js').then(async (P) => {
  const { FLOOR_LAYOUTS } = await import('/home/wuqi/code/3DMap/src/floorLayouts.js');
  const stores = JSON.parse(require('fs').readFileSync('data/stores.json','utf8')).stores;
  const inside = (x,z,poly)=>{let ins=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const[xi,zi]=poly[i],[xj,zj]=poly[j];if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)ins=!ins;}return ins;};
  for (const s of stores) console.log(s.id, s.floor, 'isOnSlab', P.isOnSlab(s.x,s.z), 'inLayoutOutline', inside(s.x,s.z,FLOOR_LAYOUTS[s.floor].outline));
});"
```

预期输出：s01 / s05 / s09 三行 `inLayoutOutline false`。

---

## 8. 分期（冻结 12-03，今天 11-30）

| 期 | 内容 | 外部依赖 | 满足 |
| --- | --- | --- | --- |
| **P0 数据收敛**（约 1 天） | `building.js` 骨架（`LEVELS` 先登 f6–f8 selectable、`DATUM`、`VERTICAL_CORES`）；`floorPlan.js` 工具化（函数加 `floorId`）；`floorView.js` 6–8F 各自轮廓/中庭；`backdropShops.js` 最小版（点位 + 文字牌背景 + 合并填充，沿用 D011 §3 口径）；删等分/删 mock 吸附/删 `backgroundShops.js`；`floorPlan.test.mjs` 重写 | **只需用户解禁**。不碰外壳、不碰 1–5F，不触碰 D011/D013 已签条款 | 消灭三套坐标口径；「每层轮廓不同」「CGV 大块」落地；A10 位置精度前提 |
| **P1 封闭 + 入口**（约 1 天） | `MASSING` 先单一裙房体块；`shell.js` 四面墙 + 全顶 + 入口门洞 + `setCutaway`（默认关）；`LEVELS` 扩到 f1–f5（`selectable:false`，判读轮廓，标 `evidence:'guide'`）；`ENTRANCES`；`guide.fromEntrance` + 跨层经垂直核；`renderFloorBar` 只渲染 selectable | **D014 签字**（覆盖 D011 §1、D013 §1） | A13-1/2/3/5 结构前提、#101 P0 |
| **P2 背景贴图**（约 0.5 天） | `bgManifest.js` + bg 通道 + `vite.config.js` 分目录扫描；5F 样板 13 张；6F 试点 3 家；`__perf.dump()` 复测 | **D014 签字** + B 推 `field-1129/bg/` | A13-5 贴图版、#107 C3/D1 |
| **P3 体量拆分 + 进入** | `MASSING` 拆多体块；`enterBuilding()` 相机沿扶梯 ride | 小程序 3D 图俯视/轴测截图（队长） | #102 指令①、A13-4 |
| **P4 精度校正** | `polygon / corridors / islands / registration` 按正交图重算；2–8F 点位坐标重测；14 个争议店名裁决 | #106 2–8F 正交图；B #65 | #106 六条验收 |

每期结束跑：`check-fps.mjs`（1440×900，≥30fps 且不降档）、`check-acceptance-cdp.mjs`、全量单测。

**风险**：
- P0 把运行时楼板从 48×56 换成各自轮廓后，s01/s05/s09 会落在板外被跳过。处理：点位单元一律以 `stores.json` 的 `(x,z)` 为中心生成（沿用 `makeSlotAt` 思路），保证不消失；轮廓只是楼板，不裁点位。B 的 #65 定版必须用统一口径重测。
- P0 的 6–8F 轮廓仍是斜拍判读（拓扑级）。这比现状「一块偏大的共用板」更接近真实，但不是米级；对外口径必须写「拓扑示意」，不能宣称实测。
- P1 之后外壳默认闭合，「全部」视图会看不到内部——总览默认机位需改为剖切开启或切到 6–8F 单层，否则 A01「打开即见 3D 楼层」会受影响。

---

## 9. 待确认（按阻塞程度排序）

1. **解禁**：本方案即「重整建筑模型」。11-28 的「暂不动建筑模型」是否解除、按 P0 开工？——用户
2. **D014 签字**：背景铺位可贴图 + 外壳改封闭 + 1–5F 建楼板。——队长
3. **坐标口径**：世界系统一到契约系，中庭轴线取 (6,−4)，运行时 (5,−8) 作废。——A（契约）+ B（实测口径）
4. **多体块依据**：各体块的平面轮廓与高度从哪来？建议队长提供小程序 3D 图的俯视/轴测截图，我据此判读；依据不到前先单一裙房体块。——队长/A
5. **入口门位**：南侧中部（星巴克/Fenty 之间）是否正确？——A（1F 正交图判读者）
6. **A13-4 档位**：「连续走位进入 6F」用相机沿扶梯 ride 实现（P2），还是要支持 WASD 手动上扶梯（工期 +1 天）？——A
7. **背景贴图目录**：统一 `field-1129/bg/`，#10 的 `field-1129/f5/` 口径作废。——A/B
8. **14 个争议店名**：`BACKDROP` 与 `floorLayouts` 对不上的（7F 春米/孔德/神盾局/直饮水站；8F 退罗街 vs 邂罗街、爷谷不泡茶 vs 爸爸不泡茶；6F 沪小胖 vs 沪小卤 等）以哪次判读为准？删除 `BACKDROP` 前需对导览牌裁决。——A
9. **总览默认视角**：外壳默认闭合后，「全部」视图默认是「闭合外观」还是「开剖切看 6–8F」？影响 A01 首屏。——A

Refs #102 #106 #107 #101
