// 场景数据真源（#102 / #106，方案见 docs/MODEL_RESTRUCTURE.md §4.1）。
// 纯数据 + 少量纯函数，**不 import three**，可在 Node 里直接跑单测。
//
// 为什么要有这个文件：此前「这栋楼长什么样」散落在四处互相矛盾——
//   shell.js 的 56×52 单盒、floorPlan.js 三层共用的 OUTLINE/ATRIUM/VERTICALS、
//   mockData.FLOORS、floorLayouts.js 的八层判读（运行时零引用）。
// 重整后：楼层、坐标基准、体量、入口、垂直核只在这里定义一次，几何层照数据建。
//
// 坐标系（与 CONTRACTS §二一致）：米；x 向东为正、z 向南为正、y 向上；
// 原点 = 契约原点（6–8F 点位坐标所在坐标系），中庭轴线固定在 (6, -4)。
// data/stores.json 的 10 个点位、A08–A11 的验收证据都在这个系里，所以不换原点。

import { FLOOR_LAYOUTS } from './floorLayouts.js';

export const FLOOR_H = 4; // 层高（米）。1F 是否更高未核，先沿用；核出后只改这里

export const DATUM = {
  xEast: true,
  zSouth: true,
  atriumAxis: [6, -4],
  note: '契约原点。floorLayouts 的判读坐标经 REGISTRATION 平移到此系。',
};

// 场景层：8 层全有。selectable=false 的层只建楼板与背景铺位，不出楼层按钮
// （ACCEPTANCE A13：楼层选择器仍只列 6–8F），但入口进入 / 跨层导航 / 第一人称可以切到。
export const LEVELS = [
  { id: 'f1', level: 1, y: -20, name: '1F 精品', selectable: false, kind: 'retail' },
  { id: 'f2', level: 2, y: -16, name: '2F 珠光', selectable: false, kind: 'retail' },
  { id: 'f3', level: 3, y: -12, name: '3F 少淑', selectable: false, kind: 'retail' },
  { id: 'f4', level: 4, y: -8, name: '4F 潮玩', selectable: false, kind: 'retail' },
  { id: 'f5', level: 5, y: -4, name: '5F 潮动', selectable: false, kind: 'retail' },
  { id: 'f6', level: 6, y: 0, name: '6F 品味', selectable: true, kind: 'retail' },
  { id: 'f7', level: 7, y: 4, name: '7F 珍馐', selectable: true, kind: 'retail' },
  { id: 'f8', level: 8, y: 8, name: '8F 欢聚', selectable: true, kind: 'retail' },
];

export const SELECTABLE_LEVELS = LEVELS.filter((l) => l.selectable);

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

// 判读坐标 → 世界坐标的配准。规则只有一条：**把该层判读的中庭中心平移到中庭轴线 (6,-4)**，不缩放。
// 为什么不缩放：试过按「10 个契约点都落进楼板」求每层缩放系数，f7/f8 要放到 1.8 倍，
// 放大后太二又落进中庭洞——契约点位与判读布局对不上，不是缩放能修的，只能等 2–8F 正交图。
// dx = 6 - atrium.cx，dz = -4 - atrium.cz（数字由 floorLayouts 的 atrium 字段算出）。
export const REGISTRATION = {
  f1: { dx: 6, dz: -2 },
  f2: { dx: 1, dz: 0 },
  f3: { dx: 0, dz: -1 },
  f4: { dx: -1, dz: 0 },
  f5: { dx: 0, dz: 1 },
  f6: { dx: 1, dz: -1 },
  f7: { dx: 1, dz: 0 },
  f8: { dx: -2, dz: -2 },
};

export function toWorld(floorId, [x, z]) {
  const r = REGISTRATION[floorId];
  if (!r) throw new Error(`没有 ${floorId} 的配准参数`);
  return [x + r.dx, z + r.dz];
}

// —— 入口 ——
// 位置依据：1F 正交图（docs/evidence/ortho-1129/l1-navscreen-1129.jpg）——南侧临科源路为主界面，
// 大门在星巴克与 Fenty Beauty 之间；PR #110 校准 f1 时已把这条写进 floorLayouts.f1.note。
// x/z 是外墙上的门洞中心；inside 是门内大堂落点；outside 是门外相机起点。
export const ENTRANCES = [
  {
    id: 'main-south',
    floor: 'f1',
    x: 8,
    z: 18.2,
    facing: 's',
    width: 6,
    height: 4,
    label: '主入口（科源路）',
    inside: { x: 8, z: 12 },
    outside: { x: 8, z: 32 },
    source: '1F 正交图判读（PR #110）；门位待现场照片确认',
  },
];

// 入口大堂补板：1F 判读轮廓的南沿（z≈11.5）离南外墙（z≈18.2）有一段空档——
// 外墙按「包住全部楼板与契约点位」取凸包，比 1F 判读轮廓靠南。
// 不补的话从门口进来第一脚踩在楼板外面。只补门洞两侧这一小块，不扩整层。
export const GROUND_PATCHES = [
  {
    name: '入口大堂',
    floor: 'f1',
    polygon: [[4, 9.5], [12, 9.5], [12, 17.8], [4, 17.8]],
    note: '为承接主入口门洞而外扩，待 1F 正交图按比例尺复核',
  },
];

// 扶梯斜升段的水平长度（对应一个层高 4m）。verticals.js 画扶梯、floorPlan.cutForCores 给斜段让位共用。
// 取 4.5 而不是常规的 7：判读的铺位矩形铺满整层，斜段每长一米都要多剔几家店——
// 7m 时全楼要剔 20+ 家，4.5m 只剔 16 家且斜段末端在每层都落在楼板上。坡度因此偏陡（约 42°），是取舍。
export const ESCALATOR_RUN = 4.5;

// —— 垂直核 ——
// 同一组扶梯 / 电梯在 8 层是同一条轴线。位置由 floorLayouts 各层 verticals 配准后聚类：
//   扶梯三簇（东 / 南 / 西北），电梯厅两处
// 并校验「每层都在楼板上、不在中庭（按缩小 1.5m 的洞算——扶梯本来就贴着中庭边）」。
// 每个扶梯核带 dir（斜升方向）：8 个方向里挑「全楼铺位损失最小 + 斜段末端在每一层都不出楼板、不进中庭」的那个，
// 三个核都落在轴向上（两条向东、一条向西）。南侧核朝北/朝南都会在 2–4F 伸出轮廓——那几层的轮廓更小。
// 注意：判读的铺位矩形是目测框的，会把真实的扶梯位置也框进去，所以**核优先、铺位让位**——
// 压到核的背景铺位会被切掉朝核的一侧（backdropShops.cutForCores），而不是把核挪开。
// 导航跨层（guide.js）与扶梯几何（verticals.js）共用这一份。拓扑级，不是实测。
export const VERTICAL_CORES = [
  { id: 'esc-e', type: 'escalator', x: 11, z: 2, dir: [1, 0], label: '东侧扶梯', floors: LEVELS.map((l) => l.id) },
  { id: 'esc-s', type: 'escalator', x: 6, z: 7, dir: [1, 0], label: '南侧扶梯', floors: LEVELS.map((l) => l.id) },
  { id: 'esc-nw', type: 'escalator', x: -5, z: -7, dir: [-1, 0], label: '西北扶梯', floors: LEVELS.map((l) => l.id) },
  { id: 'lift-1', type: 'elevator', x: -6, z: -4, label: '1号电梯厅', floors: LEVELS.map((l) => l.id) },
  { id: 'lift-2', type: 'elevator', x: 1, z: 7, label: '2号电梯厅', floors: LEVELS.map((l) => l.id) },
  { id: 'lift-3', type: 'elevator', x: 15, z: -2.5, label: '3号电梯厅', floors: LEVELS.map((l) => l.id) },
];

export function nearestCore(x, z, floorId, type = 'escalator') {
  let best = null;
  let bestD = Infinity;
  for (const c of VERTICAL_CORES) {
    if (c.type !== type || !c.floors.includes(floorId)) continue;
    const d = Math.hypot(c.x - x, c.z - z);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

// —— 体量 ——
// footprint 是八层判读轮廓 + 契约点位补板配准后的凸包（顶点由脚本算出，WorldUV 单位米，顺时针）。
// 为什么要并上补板：只包判读轮廓时，s01 / s05 / s09 的点位体块会穿出南外墙，外观图上一眼就能看到
// 三个黑块贴在立面上。外壳必须包得住它里面的一切。
// 现在只有裙房一个体块：外观照 official/building-1.jpg 里还有双塔，但塔楼的平面轮廓与高度
// **没有任何图可依据**，不凭印象画。塔楼的依据（小程序 3D 图俯视/轴测截图）到位后，在这里追加一块即可。
export const MASSING = [
  {
    id: 'podium',
    name: '裙房（购物中心）',
    footprint: [
      [-24, -7], [-23, -15], [-20, -19], [-12, -20], [0, -21], [4, -21], [12, -20], [26, -13], [28, -8],
      [28, -2], [20.1, 14.6], [14.6, 18.1], [1.2, 18.4], [-5.2, 18.4], [-16, 11], [-21, 7], [-23, 2],
    ],
    baseLevel: 1,
    topLevel: 8,
    facade: 'stone-glass',
    source: 'floorLayouts 八层轮廓 + 契约点位补板配准后的凸包（PR #105/#110）；体量拆分待对照图',
  },
];

export const ROOF_LEVEL = 9; // 屋顶面在 8F 之上一个层高；9F 屋顶花园不建内部（D011 §1）

// 楼板高度便捷值
export function floorTop(levelId) {
  const l = levelById(levelId);
  return l ? l.y : null;
}

// 全楼外接盒（相机取景用）
export const BOUNDS = (() => {
  const xs = [];
  const zs = [];
  for (const [id, L] of Object.entries(FLOOR_LAYOUTS)) {
    for (const p of L.outline) {
      const [x, z] = toWorld(id, p);
      xs.push(x);
      zs.push(z);
    }
  }
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minZ: Math.min(...zs), maxZ: Math.max(...zs),
    w: Math.max(...xs) - Math.min(...xs),
    d: Math.max(...zs) - Math.min(...zs),
  };
})();

export { FLOOR_LAYOUTS };
