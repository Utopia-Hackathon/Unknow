// 塔楼体量（#102 P3 / #118 第 2 项）。
//
// 为什么单独一个文件：体量是「这栋楼长什么样」的数据，不是渲染逻辑。
// 纯数据 + 纯函数，不 import three，可在 Node 里直接跑单测。
//
// 依据：public/assets/zhenghongcheng/official/building-1.jpg（唯一一张能读出体量的实拍）。
// 读出的事实：白色横翼片裙房（本模型 1–8F，32m）+ 一栋很高的蓝玻璃塔 + 右侧一栋较矮的蓝玻璃塔。
// 读不出的：塔楼平面轮廓、层数、确切高度、与裙房的准确进退关系——照片是斜拍，没有测绘图。
//
// 因此这里是**体量示意（block-out）**，不是实测：
//   - 平面位置用裙房包围盒的归一化比例（u=0 西 → 1 东，v=0 北 → 1 南），换裙房尺寸时自动跟随；
//   - 高度按「塔高约为裙房 2–4 倍」取整，只求远看像实拍，不求对得上层数；
//   - 不参与任何点位、导航、可行走判定——只是外观。
// 口径与 A13 的关系：塔楼在屋顶以上，不改变「四面墙闭合 / 屋顶全覆盖 / 1–5F 不可点」，
// 也不改变单层视图（单层视图隐藏塔楼，见 planScene.setPlanLayout）。

// 裙房总高 = 8 层 × 4m；planScene 会把自己的 FLOOR_H 传进来，这里只做默认值。
export const PODIUM_HEIGHT = 32;

/**
 * 塔楼体量定义。u/v 相对裙房包围盒归一化；height 为塔顶相对地面的绝对标高（米）。
 * tone: 'glass' 蓝玻璃塔 | 'stone' 浅色石材（备用）
 */
export const TOWERS = [
  {
    id: 'tower-a',
    label: '主塔（蓝玻璃，示意）',
    u0: 0.12, v0: 0.10, u1: 0.42, v1: 0.40,
    height: 132,
    tone: 'glass',
  },
  {
    id: 'tower-b',
    label: '次塔（蓝玻璃，示意）',
    u0: 0.55, v0: 0.02, u1: 0.73, v1: 0.24,
    height: 78,
    tone: 'glass',
  },
];

/**
 * 把归一化体量换算成世界坐标矩形。
 * @param {{minX:number,maxX:number,minZ:number,maxZ:number,w:number,d:number}} bounds 裙房包围盒
 * @param {Array} towers 默认 TOWERS
 * @returns {{id:string,label:string,x0:number,z0:number,x1:number,z1:number,height:number,tone:string}[]}
 */
export function towerFootprints(bounds, towers = TOWERS) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const w = maxX - minX;
  const d = maxZ - minZ;
  return towers.map((t) => {
    const x0 = minX + w * Math.min(t.u0, t.u1);
    const x1 = minX + w * Math.max(t.u0, t.u1);
    const z0 = minZ + d * Math.min(t.v0, t.v1);
    const z1 = minZ + d * Math.max(t.v0, t.v1);
    return { id: t.id, label: t.label, x0, z0, x1, z1, height: t.height, tone: t.tone };
  });
}

/** 体量最大标高（给相机取景用）。无塔楼时退回裙房高度。 */
export function massingTopY(bounds, podiumHeight = PODIUM_HEIGHT, towers = TOWERS) {
  const tops = towerFootprints(bounds, towers).map((t) => t.height);
  return tops.length ? Math.max(podiumHeight, ...tops) : podiumHeight;
}
