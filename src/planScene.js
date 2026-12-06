// 新建模场景（D015 第三步：替换旧判读几何，2026-12-02，C）
//
// 数据：data/plans/f1..f8/plan.json（平面 SVG 解析，米制、已标定/对齐）。
// 产出：每层「楼板 + 店铺体块 + 四周围墙 + 天花板」，并提供分层显隐与可行走判定。
//
// 关键尺寸（照用户 2026-12-02 的要求）：
//   FLOOR_H = 4   层高
//   SLAB_T  = 0.3 楼板厚
//   SHOP_H  = FLOOR_H - SLAB_T = 3.7 → 店铺顶面 = 上一层楼板底面，**不留缝也不重叠**
//
// 坐标系：plan(x,y) 米、y 向下 → 世界 (x, -y)；楼层 i 的地面标高 = i*FLOOR_H。
//
// 与旧模型的接口差异（详见 docs/MODEL_REPLACE.md）：
//   旧：floorLayouts.js 判读 + REGISTRATION 逐层平移 + 等分槽位 + backdropShops 切核/内收
//   新：plan.json 地块多边形直接挤出；没有再判读/再平移；走廊=void 地块，店铺=unit 地块

import * as THREE from 'three';
import { towerFootprints, massingTopY } from './massing.js';
import { addTowerFacade, buildPodiumFacade } from './planFacade.js';
import { buildF8Sample } from './planF8Sample.js';
import { addBoxes } from './planMesh.js';
import { buildFloorStorefronts } from './planStorefronts.js';

export const FLOOR_H = 4;
export const SLAB_T = 0.3;
export const SHOP_H = FLOOR_H - SLAB_T; // 3.7：顶到上一层楼板底面
export const WALL_T = 0.4;
// void（白区）含义二选一：小块 = 走廊（铺地板、可走），大块 = 中庭/空地（开洞、不铺）
export const VOID_HOLE_MIN = 60; // m²
export const EYE_H = 1.65;

export function floorBaseY(index) {
  return index * FLOOR_H;
}

// plan → 世界：x 不变，y（向下）取反成 z
export function planToWorld([px, py]) {
  return [px, -py];
}

export function pointInPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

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

// 形状坐标直接用 plan 的 (x, y)：Extrude 沿 +z，rotateX(-π/2) 后 (x,y,z)→(x,z,-y)，
// 于是世界 z = -plan.y，正好等于 planToWorld 的 (x, -y)。**不要在这里先取反**，
// 否则几何与 hull/围墙互为镜像（2026-12-02 踩过：店铺跑到墙外）。
// Chaikin 角切平滑：把凸包的折角磨圆，外立面看起来是一整块而不是拼出来的多边形。
// 平滑会略微内缩，调用方需校验「所有地块顶点仍在轮廓内」，不满足就退回原始凸包。
export function smoothPolygon(poly, iterations = 2) {
  let pts = poly;
  for (let k = 0; k < iterations; k++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    pts = out;
  }
  return pts;
}

function shapeOf(block) {
  const shape = new THREE.Shape();
  block.outer.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  for (const h of block.holes || []) {
    const hole = new THREE.Path();
    h.forEach(([x, y], i) => {
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    });
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

function extrude(shape, height) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2); // +z → +y
  geo.computeVertexNormals();
  return geo;
}

const MATS = {};
// The large and small ovals are visible on the stacked guide plans and in the entrance and atrium footage.
const MAIN_ATRIUM = { f2: 'w001', f3: 'w001', f4: 'w002', f5: 'w003', f6: 'w002', f7: 'w002', f8: 'w001' };
const SOUTH_ATRIUM = { f2: 'w004', f3: 'w005', f4: 'w005', f5: 'w006', f6: 'w009', f7: 'w005', f8: 'w002' };

function addAtriumTrim(group, polygon, y, materials) {
  const band = [];
  const light = [];
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i];
    const [bx, bz] = polygon[(i + 1) % polygon.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.05) continue;
    const x = (ax + bx) / 2;
    const z = (az + bz) / 2;
    const angle = Math.atan2(az - bz, bx - ax);
    band.push({ center: [x, y + 0.12, z], size: [length + 0.025, 0.24, 0.038], angle });
    light.push({ center: [x, y + 0.038, z], size: [length, 0.025, 0.054], angle });
  }
  addBoxes(group, 'plan-atrium-trim', materials.atriumTrim, band);
  addBoxes(group, 'plan-atrium-light', materials.atriumLight, light);
}

function mats() {
  if (MATS.slab) return MATS;
  MATS.slab = new THREE.MeshStandardMaterial({ color: 0xc8ccd4, roughness: 0.95, side: THREE.DoubleSide });
  MATS.corridor = new THREE.MeshStandardMaterial({ color: 0xb4b9c3, roughness: 0.95, side: THREE.DoubleSide });
  MATS.shopA = new THREE.MeshStandardMaterial({ color: 0x9c93c4, roughness: 0.85 });
  MATS.shopB = new THREE.MeshStandardMaterial({ color: 0x8b94a6, roughness: 0.9 });
  MATS.wall = new THREE.MeshStandardMaterial({ color: 0xd9d5cc, roughness: 0.92, side: THREE.DoubleSide });
  MATS.ceiling = new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.95, side: THREE.DoubleSide });
  MATS.atriumTrim = new THREE.MeshStandardMaterial({ color: 0xb68c5c, roughness: 0.49, metalness: 0.38 });
  MATS.atriumLight = new THREE.MeshStandardMaterial({ color: 0xffe5be, emissive: 0xffae50, emissiveIntensity: 0.75 });
  MATS.ledge = new THREE.MeshStandardMaterial({ color: 0x6f7683, roughness: 0.95, side: THREE.DoubleSide });
  MATS.ledge = new THREE.MeshStandardMaterial({ color: 0x6f7683, roughness: 0.95, side: THREE.DoubleSide });
  return MATS;
}

/**
 * 建整个模型。
 * @param {{floor:string, plan:object}[]} plans 按楼层序（f1 在前）
 * @param {{align?:object}} opts align: CALIBRATION.json 的 floors 表（plan dx/dz → 世界 dx/-dz）
 */
export function buildPlanFloors(plans, { align = null } = {}) {
  const m = mats();
  const group = new THREE.Group();
  group.userData = { kind: 'plan-floors' };
  const floors = [];
  const allHullPts = [];
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;

  // —— 第一遍：收集每层的世界顶点（带层间对齐）——
  const perFloorPts = plans.map(({ floor, plan }) => {
    const off = align?.[floor];
    const dx = off?.dx || 0;
    const dz = off?.dz || 0;
    const pts = [];
    for (const b of plan.blocks) {
      for (const [px, py] of b.outer) {
        const [wx, wz] = planToWorld([px, py]);
        pts.push([wx + dx, wz - dz]);
      }
    }
    return pts;
  });
  for (const pts of perFloorPts) {
    for (const [wx, wz] of pts) {
      allHullPts.push([wx, wz]);
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz;
      if (wz > maxZ) maxZ = wz;
    }
  }

  // —— 公共外壳轮廓：八层共用一个（用户 2026-12-02：外壳要「一个光滑的整体」）——
  // 逐层各用各的凸包会叠成台阶状；统一轮廓后每层的楼板与围墙完全对齐，外立面连成一体。
  const rawHull = convexHull(allHullPts);
  // 平滑会切掉凸包顶点 → 按比例外扩，找到「刚好包住所有地块顶点」的最小倍数（≤1.06）
  const smoothBase = smoothPolygon(rawHull, 2);
  const cxs = smoothBase.reduce((a, p) => a + p[0], 0) / smoothBase.length;
  const czs = smoothBase.reduce((a, p) => a + p[1], 0) / smoothBase.length;
  let commonHull = rawHull;
  for (let k = 1; k <= 1.061; k += 0.005) {
    const cand = smoothBase.map(([x, z]) => [cxs + (x - cxs) * k, czs + (z - czs) * k]);
    if (allHullPts.every(([x, z]) => pointInPolygon(x, z, cand))) { commonHull = cand; break; }
  }

  // 每层自己的轮廓（平滑 + 外扩到包住本层地块）：地板贴着本层走，
  // 不再套用 8 层总包络（否则小楼层会多出一大圈空白）。
  function tightHull(pts) {
    const raw = convexHull(pts);
    const base = smoothPolygon(raw, 2);
    const cx0 = base.reduce((a, p) => a + p[0], 0) / base.length;
    const cz0 = base.reduce((a, p) => a + p[1], 0) / base.length;
    for (let k = 1; k <= 1.061; k += 0.005) {
      const cand = base.map(([x, z]) => [cx0 + (x - cx0) * k, cz0 + (z - cz0) * k]);
      if (pts.every(([x, z]) => pointInPolygon(x, z, cand))) return cand;
    }
    return raw;
  }

  plans.forEach(({ floor, plan, names }, index) => {
    const y = floorBaseY(index);
    const fg = new THREE.Group();
    fg.userData = { kind: 'plan-floor', floor, index, y };

    const off = align?.[floor];
    const dx = off?.dx || 0;
    const dz = off?.dz || 0;

    // The floor-plan trace does not encode every shop's fill correctly.
    // Use the reviewed shop labels to restore those blocks as solid premises.
    const blocks = plan.blocks.map((block) =>
      block.kind === 'void' && names?.[block.id]?.kind === 'shop' && names[block.id].name
        ? { ...block, kind: 'unit' }
        : block);
    const units = [];
    const hull = tightHull(perFloorPts[index]); // 地板/天花板贴本层（外壳另用 commonHull）

    // —— 地板：按地块铺，不再铺满整个凸包 ——
    // 用户 2026-12-02：「按平面建模，不要空白这么多」。凸包会把图上的大块白区（中庭/空地）
    // 也铺成地板，看着就是一片空白；这里按地块走：
    //   unit        → 铺地板 + 起体块
    //   void 小块   → 铺地板（走廊，可走）
    //   void 大块   → 开洞（中庭/空地，不铺、不可走）
    // 地板 = 本层轮廓 − 大 void（中庭/空地开洞）
    let holes = 0;
    const holesPoly = [];
    const atriums = [];
    const slabShape = new THREE.Shape();
    hull.forEach(([wx, wz], i) => (i === 0 ? slabShape.moveTo(wx, -wz) : slabShape.lineTo(wx, -wz)));
    slabShape.closePath();
    for (const b of blocks) {
      const primaryAtrium = b.id === MAIN_ATRIUM[floor];
      const atrium = primaryAtrium || b.id === SOUTH_ATRIUM[floor];
      if (b.kind !== 'void' || (!atrium && b.areaPx <= VOID_HOLE_MIN)) continue;
      holes += 1;
      const world = b.outer.map(([px, py]) => { const [wx, wz] = planToWorld([px, py]); return [wx + dx, wz - dz]; });
      holesPoly.push(world);
      if (atrium) atriums.push({ id: b.id, poly: world, primary: primaryAtrium });
      if (atrium) addAtriumTrim(fg, world, y, m);
      const hole = new THREE.Path();
      world.forEach(([wx, wz], i) => (i === 0 ? hole.moveTo(wx, -wz) : hole.lineTo(wx, -wz)));
      hole.closePath();
      slabShape.holes.push(hole);
    }
    const slab = new THREE.Mesh(extrude(slabShape, SLAB_T), m.slab);
    slab.position.set(0, y, 0);
    slab.userData = { kind: 'plan-slab', floor };
    fg.add(slab);

    // —— 裙板：本层地板与统一外壳之间那圈空隙 ——
    // 外壳是 8 层总包络，小一点的楼层会露出一圈黑边。补一块低 8cm 的暗色板，
    // 读作「下沉的地面」，既不是空，也不假装能走（行走判定仍按本层地板）。
    const ledgeShape = new THREE.Shape();
    commonHull.forEach(([wx, wz], i) => (i === 0 ? ledgeShape.moveTo(wx, -wz) : ledgeShape.lineTo(wx, -wz)));
    ledgeShape.closePath();
    for (const h of holesPoly) {
      const path = new THREE.Path();
      h.forEach(([wx, wz], i) => (i === 0 ? path.moveTo(wx, -wz) : path.lineTo(wx, -wz)));
      path.closePath();
      ledgeShape.holes.push(path);
    }
    const ledge = new THREE.Mesh(extrude(ledgeShape, SLAB_T), m.ledge);
    ledge.position.set(0, y - 0.08, 0);
    ledge.userData = { kind: 'plan-ledge', floor };
    fg.add(ledge);
    const addShaftOpening = (polygon) => {
      if (!Array.isArray(polygon) || polygon.length < 3 ||
          !polygon.every(([x, z]) => Number.isFinite(x) && Number.isFinite(z))) return false;
      const hole = new THREE.Path();
      polygon.forEach(([x, z], i) => (i === 0 ? hole.moveTo(x, -z) : hole.lineTo(x, -z)));
      hole.closePath();
      holesPoly.push(polygon);
      slabShape.holes.push(hole);
      ledgeShape.holes.push(hole);
      slab.geometry.dispose();
      slab.geometry = extrude(slabShape, SLAB_T);
      ledge.geometry.dispose();
      ledge.geometry = extrude(ledgeShape, SLAB_T);
      ceiling.geometry.dispose();
      ceiling.geometry = new THREE.ShapeGeometry(slabShape).rotateX(-Math.PI / 2);
      return true;
    };



    // —— 店铺体块：unit 地块，顶面 = 上一层楼板底面 ——
    for (const b of blocks) {
      if (b.kind !== 'unit') continue;
      const shape = shapeOf(b);
      const shop = new THREE.Mesh(extrude(shape, SHOP_H), b.fill === '#dad3fb' ? m.shopA : m.shopB);
      shop.position.set(dx, y + SLAB_T, -dz); // 顶面 = y + SLAB_T + SHOP_H = y + FLOOR_H
      shop.userData = { kind: 'plan-shop', floor, blockId: b.id };
      fg.add(shop);
      const world = b.outer.map(([px, py]) => { const [wx, wz] = planToWorld([px, py]); return [wx + dx, wz - dz]; });
      units.push({ poly: world, bbox: bboxOf(world) });
    }
    // —— 天花板：本层顶面（= 上一层楼板底面），第一人称时打开 ——
    // 形状跟着「本层地板」走（凸包挖掉大 void），否则抬头会看到一块盖住中庭的平板。
    const ceilingGeo = new THREE.ShapeGeometry(slabShape);
    ceilingGeo.rotateX(-Math.PI / 2);
    const ceiling = new THREE.Mesh(ceilingGeo, m.ceiling);
    ceiling.position.set(0, y + FLOOR_H - 0.005, 0); // slabShape 已在世界坐标系，避免重复平移。
    ceiling.userData = { kind: 'plan-ceiling', floor };
    ceiling.visible = false;
    fg.add(ceiling);

    fg.visible = false;
    group.add(fg);
    const floorModel = {
      id: floor, index, y, group: fg, ceiling, units, hull, align: off || null,
      holes, holesPoly, atriums,
    };
    floorModel.addShaftOpening = addShaftOpening;
    floors.push(floorModel);
    if (floor === 'f8') {
      const sample = buildF8Sample({
        blocks,
        ground: y + SLAB_T,
        ceilingY: y + FLOOR_H,
        toWorld: ([px, py]) => [px + dx, -py - dz],
        canWalk: (x, z, margin) => isWalkable({ floors }, floor, x, z, margin),
        hasAtrium: blocks.some((b) => b.id === 'w001' && b.kind === 'void' && b.areaPx > VOID_HOLE_MIN),
      });
      if (sample) {
        fg.add(sample.group);
        floorModel.overhead = sample.overhead;
        floorModel.setLandingOpening = sample.setLandingOpening;
      }
    } else {
      const storefronts = buildFloorStorefronts({
        floor,
        blocks,
        names,
        ground: y + SLAB_T,
        toWorld: ([px, py]) => [px + dx, -py - dz],
        canWalk: (x, z, margin) => isWalkable({ floors }, floor, x, z, margin),
      });
      if (storefronts) {
        fg.add(storefronts.group);
        floorModel.storefronts = {
          targetCount: storefronts.group.userData.targetCount,
          namedCount: storefronts.selection.shops.length,
          visibleCount: storefronts.group.userData.frontages.length,
          photoCount: storefronts.group.userData.photoFrontages.length,
        };
      }
    }
  });

  // —— 整体外壳（用户 2026-12-02：外壳要「一个光滑的整体」）——
  // 不做逐层围墙：8 层各一圈会在每 4m 留一道接缝。这里是一面从地面到屋顶的连续墙，
  // 分层显示靠裁剪面：看某一层时把墙裁到该层顶面，墙以上的部分自然消失。
  const totalH = Math.max(1, plans.length) * FLOOR_H;
  const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), totalH + 1); // 保留 y <= constant
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xd9d5cc, roughness: 0.92, metalness: 0.02, side: THREE.DoubleSide, clippingPlanes: [],
  });
  const shell = new THREE.Group();
  shell.userData = { kind: 'plan-shell' };
  for (let i = 0; i < commonHull.length; i++) {
    const a = commonHull[i];
    const b = commonHull[(i + 1) % commonHull.length];
    const ddx = b[0] - a[0];
    const ddz = b[1] - a[1];
    const len = Math.hypot(ddx, ddz);
    if (len < 1e-6) continue;
    let nx = ddz / len;
    let nz = -ddx / len;
    if (nx * (a[0] - cxOf(commonHull)) + nz * (a[1] - czOf(commonHull)) > 0) { nx = -nx; nz = -nz; }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, totalH, WALL_T), wallMat);
    // 内表面压进轮廓 5cm：盖住楼板/天花板的边，避免共面产生每层一道亮线
    wall.position.set((a[0] + b[0]) / 2 + nx * 0.15, totalH / 2, (a[1] + b[1]) / 2 + nz * 0.15);
    wall.rotation.y = Math.atan2(-ddz, ddx);
    wall.userData = { kind: 'plan-shell-wall', edgeIndex: i };
    shell.add(wall);
  }
  const facade = buildPodiumFacade(commonHull, Math.max(1, plans.length), FLOOR_H);
  shell.add(facade);
  // 屋顶：盖住整体轮廓，边缘略收，读作女儿墙
  const roofShape = new THREE.Shape();
  commonHull.forEach(([wx, wz], i) => (i === 0 ? roofShape.moveTo(wx, -wz) : roofShape.lineTo(wx, -wz)));
  roofShape.closePath();
  const roofGeo = new THREE.ShapeGeometry(roofShape);
  // roofShape 的二维 y 是 -世界 z，旋转方向须与楼板一致。
  // 反向旋转会把屋面沿 z 轴镜像，露出屋顶和外墙之间的缺口。
  roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0xc7c2b8, roughness: 0.95, side: THREE.DoubleSide }));
  roof.position.y = totalH + 0.06; // 抬 6cm：避开 8F 店铺顶面（同高会 z-fighting）
  roof.userData = { kind: 'plan-roof' };
  shell.add(roof);
  group.add(shell);

  // —— 塔楼体量（#102 P3 / #118 第 2 项）——
  // 实拍是「白色横翼片裙房 + 两栋蓝玻璃塔」，此前只有一个方盒，远看认不出是正弘城。
  // 这里按 data/massing.js 的比例在屋顶上摆两个方块：只做外观，不参与点位与可行走。
  // 只在「全部」视图显示；看单层时随外壳一起收起（分层裁剪只管墙，塔楼要自己隐藏）。
  const podiumBounds = { minX, maxX, minZ, maxZ, w: maxX - minX, d: maxZ - minZ };
  const massing = new THREE.Group();
  massing.userData = { kind: 'plan-massing' };
  // 蓝玻璃：场景没有环境贴图，metalness 一高就会发黑（金属只反射环境、不反射直射光），
  // 所以玻璃走「低金属 + 低粗糙」的漫反射近似，远看是冷灰蓝的玻璃面。
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x66879e, roughness: 0.32, metalness: 0.08,
  });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xcfd8dd, roughness: 0.6, metalness: 0.1 });
  const towers = towerFootprints(podiumBounds);
  for (const t of towers) {
    const w = Math.max(1, t.x1 - t.x0);
    const d = Math.max(1, t.z1 - t.z0);
    const h = t.height - totalH;
    if (h <= 0) continue;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassMat);
    // 沉进屋顶 0.2m：避免与屋面共面闪光
    body.position.set((t.x0 + t.x1) / 2, totalH - 0.2 + h / 2, (t.z0 + t.z1) / 2);
    body.userData = { kind: 'plan-tower', towerId: t.id };
    massing.add(body);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.9, d + 0.8), crownMat);
    crown.position.set((t.x0 + t.x1) / 2, t.height - 0.45, (t.z0 + t.z1) / 2);
    crown.userData = { kind: 'plan-tower-crown', towerId: t.id };
    massing.add(crown);
  }
  addTowerFacade(massing, towers, totalH);
  group.add(massing);

  /** 裁剪外壳：null = 不裁（全部视图）；数字 = 只保留该高度以下（看单层） */
  function setShellCut(cutY) {
    const all = cutY == null;
    if (!all) cutPlane.constant = cutY;
    wallMat.clippingPlanes = all ? [] : [cutPlane];
    roof.visible = all;
    facade.visible = all;
    massing.visible = all;
    wallMat.needsUpdate = true;
  }
  setShellCut(null);

  return {
    group,
    floors,
    shell,
    massing,
    towers,
    setShellCut,
    setMassingVisible(on) { massing.visible = !!on; },
    bounds: {
      minX, maxX, minZ, maxZ, w: maxX - minX, d: maxZ - minZ,
      topY: totalH,
      towerTopY: massingTopY(podiumBounds, totalH),
    },
    hull: commonHull,
  };
}

function bboxOf(poly) {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}
function cxOf(hull) { return hull.reduce((s, p) => s + p[0], 0) / hull.length; }
function czOf(hull) { return hull.reduce((s, p) => s + p[1], 0) / hull.length; }

/**
 * 分层显隐（用户 2026-12-02 规则）：
 *  - 第三人称看某层：只显示该层（楼板/店铺/围墙），高于该层的一律隐藏
 *  - 第一人称：同上层 + 打开本层天花板（头顶不露天）
 *  - 'all'：全部楼层，天花板关闭
 */
export function setPlanLayout(model, floorId, { firstPerson = false, all = false } = {}) {
  const target = model.floors.find((f) => f.id === floorId);
  for (const escalator of model.escalatorMeshes || []) {
    const endpoints = (escalator.userData.floors || [])
      .map((id) => model.floors.findIndex((floor) => floor.id === id));
    const targetIndex = target ? model.floors.indexOf(target) : -1;
    // 跨两层扶梯在中间楼层同样可见；只检查起终层会让扶梯在中间层消失。
    escalator.visible = all || (targetIndex >= 0 && endpoints.length === 2 &&
      endpoints.every((index) => index >= 0) &&
      targetIndex >= Math.min(...endpoints) && targetIndex <= Math.max(...endpoints));
  }
  for (const f of model.floors) {
    const on = all ? true : (target ? f.id === target.id : false);
    f.group.visible = on;
    f.ceiling.visible = on && !all && firstPerson;
    if (f.overhead) f.overhead.visible = f.ceiling.visible;
  }
  // 外壳裁剪：全部视图不裁；看单层时裁到该层顶面（墙以上的部分消失，等于「更高的楼层全隐藏」）
  model.setShellCut?.(all || !target ? null : target.y + FLOOR_H);
  return !!target || all;
}

/**
 * 可行走判定：站在本层「楼板覆盖范围内」，且不撞进店铺体块。
 * margin：与店铺/墙的安全距离（米）。
 */
export function isWalkable(model, floorId, x, z, margin = 0.35) {
  const f = model.floors.find((it) => it.id === floorId);
  if (!f) return false;
  // 门洞可走区是唯一允许越过外墙轮廓的区域；中庭/开洞仍照常阻挡。
  if ((f.walkRegions || []).some((region) => pointInPolygon(x, z, region))) {
    return !(f.holesPoly || []).some((hole) => pointInPolygon(x, z, hole) ||
      distToPolygon(x, z, hole) < margin);
  }
  // 1) 必须在外壳轮廓内，且离外墙留 margin
  if (!pointInPolygon(x, z, f.hull)) return false;
  if (distToPolygon(x, z, f.hull) < margin + WALL_T) return false;
  // 2) 不能站在开洞的 void（中庭/空地）上——那里没有地板
  for (const h of f.holesPoly || []) {
    if (pointInPolygon(x, z, h)) return false;
    if (distToPolygon(x, z, h) < margin) return false;
  }
  for (const u of f.units) {
    const bb = u.bbox;
    if (x < bb.x0 - margin || x > bb.x1 + margin || z < bb.z0 - margin || z > bb.z1 + margin) continue;
    if (pointInPolygon(x, z, u.poly)) return false;
    // 贴边：按多边形边距再判一次（避免从斜边穿进去）
    if (distToPolygon(x, z, u.poly) < margin) return false;
  }
  return true;
}

export function distToPolygon(x, z, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

/** 某层的推荐起步点：面积最大的走廊/空场中心（没有空场就退回凸包质心）。 */
export function startPointOf(model, floorId) {
  const f = model.floors.find((it) => it.id === floorId);
  if (!f) return [0, 0];
  const cx = cxOf(f.hull);
  const cz = czOf(f.hull);
  if (isWalkable(model, floorId, cx, cz, 0.5)) return [cx, cz];
  // 质心落在店铺里：在凸包内按 1.5m 网格找一个可走点（离店铺多的优先）
  const bb = bboxOf(f.hull);
  let best = null;
  for (let x = bb.x0 + 1; x < bb.x1; x += 1.5) {
    for (let z = bb.z0 + 1; z < bb.z1; z += 1.5) {
      if (!isWalkable(model, floorId, x, z, 0.6)) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (!best || d < best.d) best = { x, z, d };
    }
  }
  return best ? [best.x, best.z] : [cx, cz];
}

function polygonCenter(poly) {
  return poly.reduce((sum, [x, z]) => ({ x: sum.x + x / poly.length, z: sum.z + z / poly.length }),
    { x: 0, z: 0 });
}

function clearViewToAtrium(model, floorId, from, atrium) {
  const target = polygonCenter(atrium.poly);
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 1.2) return false;
  for (let travelled = 0.6; travelled < distance; travelled += 0.45) {
    const x = from.x + dx * travelled / distance;
    const z = from.z + dz * travelled / distance;
    // The aimed ray reaches the open void just after the walkable rim; stop
    // checking there instead of treating the intentional hole as a blocker.
    if (pointInPolygon(x, z, atrium.poly) || distToPolygon(x, z, atrium.poly) < 0.65) return true;
    if (!isWalkable(model, floorId, x, z, 0.12)) return false;
  }
  return true;
}

/**
 * First-person entry pose. Keep the tested walkable start point when its sight
 * line reaches the main atrium; otherwise walk around that atrium and choose a
 * clear, adjacent public-corridor point. The target is the atrium itself so a
 * floor never opens facing a storefront photo wall.
 */
export function firstPersonPoseOf(model, floorId) {
  const f = model.floors.find((it) => it.id === floorId);
  if (!f) return null;
  const [startX, startZ] = startPointOf(model, floorId);
  const atrium = f.atriums?.find((item) => item.primary) ?? f.atriums?.[0] ?? null;
  if (!atrium) {
    const center = polygonCenter(f.hull);
    return {
      x: startX, z: startZ,
      lookAt: { x: center.x, y: f.y + SLAB_T + EYE_H * 0.78, z: center.z },
      source: 'floor-center',
    };
  }

  const center = polygonCenter(atrium.poly);
  const start = { x: startX, z: startZ };
  if (clearViewToAtrium(model, floorId, start, atrium)) {
    return {
      ...start,
      lookAt: { x: center.x, y: f.y + SLAB_T + EYE_H * 0.72, z: center.z },
      source: `start:${atrium.id}`,
    };
  }

  const candidates = [];
  for (let i = 0; i < atrium.poly.length; i += 1) {
    const a = atrium.poly[i];
    const b = atrium.poly[(i + 1) % atrium.poly.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.5) continue;
    const nx = dz / length;
    const nz = -dx / length;
    for (const n of [-1, 1]) {
      for (const offset of [1.0, 1.5, 2.2, 3.1]) {
        const point = {
          x: (a[0] + b[0]) / 2 + nx * n * offset,
          z: (a[1] + b[1]) / 2 + nz * n * offset,
        };
        if (!isWalkable(model, floorId, point.x, point.z, 0.42)) continue;
        if (!clearViewToAtrium(model, floorId, point, atrium)) continue;
        candidates.push({ ...point, distance: Math.hypot(point.x - startX, point.z - startZ) });
      }
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const best = candidates[0] ?? start;
  return {
    x: best.x, z: best.z,
    lookAt: { x: center.x, y: f.y + SLAB_T + EYE_H * 0.72, z: center.z },
    source: `atrium-rim:${atrium.id}`,
  };
}

export function polyArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  }
  return a / 2;
}
