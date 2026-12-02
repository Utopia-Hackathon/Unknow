// 平面建模引擎（D015 两图制重建，2026-11-30，C）
//
// 输入：`data/plans/f<层>/plan.json`（scripts/plan-svg.mjs 从平面 SVG 解析的地块几何）。
// 输出：three.js 场景几何——每层楼板（地块 + 内部空场铺成整层地面）、地块体块（未命名、无贴图）、
//       外壳（全部地块凸包的四面墙 + 顶）。
//
// 与旧建模的关系：旧的 floorLayouts 判读几何**不进这里**。本模块只信 plan.json——
// SVG 里有什么块就建什么块，不猜尺寸、不补槽位、不编名字（名字/贴图是 D015 第二阶段）。
//
// 坐标系：
//   plan.json  —— 米，y 向下，原点=画布左上（SVG 口径）
//   世界       —— x 向东、z 向南、y 向上（与 CONTRACTS §二一致）；平面中心对到 x/z=0
//   楼层       —— f1 在 y=0，每层 +4m（FLOOR_H）

import * as THREE from 'three';

export const FLOOR_H = 4;
export const SLAB_T = 0.3;
export const UNIT_H = 3.2; // 地块体块高（未精修；等命名/贴图阶段再分层高）

// —— 纯函数（可单测，不 import 也能跑） ——

export function planToWorld(viewBox, [px, py]) {
  return [px - viewBox.x - viewBox.w / 2, py - viewBox.y - viewBox.h / 2];
}

// 世界 x/z 平面上的凸包（Andrew monotone chain）。外壳用：全部地块的凸包 = 建筑外边界。
export function convexHull(points) {
  const pts = [...points].sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export function planStats(plans) {
  const out = {};
  for (const { floor, plan } of plans) {
    const k = { unit: 0, void: 0 };
    for (const b of plan.blocks) k[b.kind] = (k[b.kind] || 0) + 1;
    out[floor] = { ...k, scale: plan.scale, outside: plan.outsideCount ?? null };
  }
  return out;
}

// —— three 侧 ——

function shapeFromBlock(block, viewBox) {
  const shape = new THREE.Shape();
  block.outer.forEach(([x, y], i) => {
    const [wx, wz] = planToWorld(viewBox, [x, y]);
    // 形状坐标 (x, z)；挤出后 rotateX(-π/2) 把形状 y 变成世界 -z，所以这里直接传 (wx, wz)
    if (i === 0) shape.moveTo(wx, wz);
    else shape.lineTo(wx, wz);
  });
  shape.closePath();
  for (const h of block.holes || []) {
    const hole = new THREE.Path();
    h.forEach(([x, y], i) => {
      const [wx, wz] = planToWorld(viewBox, [x, y]);
      if (i === 0) hole.moveTo(wx, wz);
      else hole.lineTo(wx, wz);
    });
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

function extrudeUp(shape, height) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  // +z 挤出 → rotateX(-π/2) 后朝 +y
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

const MAT = {
  slab: null,        // 楼板（地块 + 空场同一套）
  unitA: null,       // 紫地块体块（一般=租赁铺位）
  unitB: null,       // 灰地块体块（一般=后勤/设备）
  wall: null,
  roof: null,
};

function materials() {
  if (MAT.slab) return MAT;
  MAT.slab = new THREE.MeshStandardMaterial({
    color: 0xb9c0cc, roughness: 0.95, metalness: 0.02, side: THREE.DoubleSide,
  });
  MAT.unitA = new THREE.MeshStandardMaterial({
    color: 0x8f86b8, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide,
  });
  MAT.unitB = new THREE.MeshStandardMaterial({
    color: 0x7c8494, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide,
  });
  MAT.wall = new THREE.MeshStandardMaterial({
    color: 0x9aa3b2, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide,
  });
  MAT.roof = new THREE.MeshStandardMaterial({
    color: 0xc7c2b8, roughness: 0.92, metalness: 0.03, side: THREE.DoubleSide,
  });
  return MAT;
}

/**
 * 从 plan.json 列表建整个模型。
 * @param {{floor:string, plan:object}[]} plans  已按层序（f1 在前）
 * @returns {{group:THREE.Group, floors:object[], hull:number[][], bounds:object}}
 */
export function buildPlanModel(plans, { align = null } = {}) {
  const mat = materials();
  const group = new THREE.Group();
  group.userData = { kind: 'plan-model' };
  const floors = [];
  const hullPts = [];
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;

  plans.forEach(({ floor, plan }, idx) => {
    const y0 = idx * FLOOR_H;
    const fg = new THREE.Group();
    fg.userData = { kind: 'plan-floor', floor, y: y0 };
    let units = 0;
    let voids = 0;

    for (const b of plan.blocks) {
      const shape = shapeFromBlock(b, plan.viewBox);
      // 楼板：地块与内部空场都铺（描摹产物是平面分区，互不重叠，同层不会 z-fight）
      const slab = new THREE.Mesh(extrudeUp(shape, SLAB_T), mat.slab);
      slab.position.y = y0;
      slab.userData = { kind: 'plan-slab', floor, blockId: b.id };
      fg.add(slab);

      if (b.kind === 'unit') {
        const vol = new THREE.Mesh(extrudeUp(shape, UNIT_H), b.fill === '#dad3fb' ? mat.unitA : mat.unitB);
        vol.position.y = y0 + SLAB_T;
        vol.userData = { kind: 'plan-unit', floor, blockId: b.id };
        fg.add(vol);
        units += 1;
      } else {
        voids += 1;
      }

      for (const [x, z] of b.outer) {
        const [wx, wz] = planToWorld(plan.viewBox, [x, z]);
        hullPts.push([wx, wz]);
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }

    // 层间对齐（scripts/plan-align.mjs 的产物）：plan 坐标 (dx,dz) → 世界 (dx, 0, -dz)
    // 各层 SVG 来源不同、包围盒中心不等于建筑中心，不对齐会错位 2–6m。
    const off = align?.[floor];
    if (off) fg.position.set(off.dx || 0, 0, -(off.dz || 0));

    fg.visible = false;
    group.add(fg);
    floors.push({ floor, y: y0, group: fg, units, voids, align: off || null });
  });

  // —— 外壳：全部地块的凸包，四面墙 + 顶 ——
  const hull = convexHull(hullPts);
  const shell = new THREE.Group();
  shell.userData = { kind: 'plan-shell' };
  const topY = Math.max(0, plans.length - 1) * FLOOR_H + FLOOR_H;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, topY, 0.4), mat.wall);
    wall.position.set((a[0] + b[0]) / 2, topY / 2, (a[1] + b[1]) / 2);
    wall.rotation.y = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    wall.userData = { kind: 'plan-wall' };
    shell.add(wall);
  }
  const roofShape = new THREE.Shape();
  hull.forEach(([x, z], i) => (i === 0 ? roofShape.moveTo(x, z) : roofShape.lineTo(x, z)));
  roofShape.closePath();
  const roof = new THREE.Mesh(extrudeUp(roofShape, 0.4), mat.roof);
  roof.position.y = topY;
  roof.userData = { kind: 'plan-roof' };
  shell.add(roof);
  shell.visible = false;
  group.add(shell);

  return {
    group,
    floors,
    hull,
    shell,
    bounds: { minX, maxX, minZ, maxZ, w: maxX - minX, d: maxZ - minZ, topY },
  };
}

/**
 * 切层：只显示该层；'all' 显示全部层。
 * 外壳默认收起——预览页的目的是核对「每层地块对不对」，壳一立起来就什么都看不见了；
 * 需要看外观时由调用方显式打开（plan.html 的「外壳」开关）。
 */
export function setPlanFloor(model, floorId, { shell = false } = {}) {
  const isAll = floorId === 'all';
  for (const f of model.floors) f.group.visible = isAll || f.floor === floorId;
  model.shell.visible = !!shell;
  return true;
}
