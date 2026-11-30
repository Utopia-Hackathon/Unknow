// 楼层几何工具（纯函数，无 DOM / 无 three，可在 Node 里跑单测）。
//
// 重整前这里存着「三层共用」的 OUTLINE / ATRIUM / VERTICALS / BACKDROP——那是 11-27
// 照斜拍导览牌估的一套硬编码，与 floorLayouts.js 的八层判读互相矛盾，是「模型不像」的根因之一。
// 重整后：**数据只在 building.js / floorLayouts.js / stores.json，这里只做几何计算**，
// 所有判定函数都带 floorId——每层轮廓与中庭位置各不相同。
import { FLOOR_LAYOUTS } from './floorLayouts.js';
import { toWorld, GROUND_PATCHES, VERTICAL_CORES, nearestCore, ENTRANCES, FLOOR_H, ESCALATOR_RUN } from './building.js';

// 朝向 → 单位法线（铺位正面朝走廊的方向）
export const FACE_NORMAL = {
  n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0],
};

export function pointInPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// 有向面积（ shoelace ）。符号表示绕向，取绝对值才是面积。
export function polygonArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  }
  return a / 2;
}

export function polygonCentroid(poly) {
  // 以顶点平均近似质心；对这里的小四边形足够，且对凹多边形也不会落到外面
  const n = poly.length;
  const x = poly.reduce((s, p) => s + p[0], 0) / n;
  const z = poly.reduce((s, p) => s + p[1], 0) / n;
  return [x, z];
}

// 点到多边形边界的最近距离
export function distToPolygonEdge(x, z, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    const dx = bx - ax;
    const dz = bz - az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

// 轴对齐矩形：cx/cz 中心，w 沿 x，d 沿 z
export function rectPolygon(cx, cz, w, d) {
  const hw = w / 2;
  const hd = d / 2;
  return [[cx - hw, cz - hd], [cx + hw, cz - hd], [cx + hw, cz + hd], [cx - hw, cz + hd]];
}

// 把一个多边形整体平移，使其顶点平均中心落到 (cx, cz)
export function translateTo(poly, cx, cz) {
  const [px, pz] = polygonCentroid(poly);
  return poly.map(([x, z]) => [x - px + cx, z - pz + cz]);
}

// 多边形外扩 margin（顶点沿「中心 → 顶点」方向推；对小凸块够用，不追求精确 offset）
export function expandPolygon(poly, margin) {
  const [cx, cz] = polygonCentroid(poly);
  return poly.map(([x, z]) => {
    const dx = x - cx;
    const dz = z - cz;
    const len = Math.hypot(dx, dz) || 1;
    return [x + (dx / len) * margin, z + (dz / len) * margin];
  });
}

// 契约点位的补板（slabPatchesFor 的结果），按层登记后并入 getLayout().patches，
// 这样 isOnSlab / 楼板几何 / 行走判定看到的是同一份。
const pointPatches = new Map();
const pointsByFloor = new Map();

/** 载入 stores.json 之后调用一次：算出伸出轮廓的点位的补板，并登记各层点位（供铺位让位用）。 */
export function registerPoints(points) {
  pointPatches.clear();
  pointsByFloor.clear();
  for (const L of Object.keys(FLOOR_LAYOUTS)) {
    const layout = getLayout(L);
    const mine = points.filter((s) => s.floor === L);
    pointsByFloor.set(L, mine);
    const ps = slabPatchesFor(mine, layout);
    if (ps.length) pointPatches.set(L, ps);
  }
  layoutCache.clear();
}

// 一层布局的世界坐标视图（带缓存）。outline / atrium / islands / shops / zones 全部已配准。
const layoutCache = new Map();

export function getLayout(floorId) {
  if (layoutCache.has(floorId)) return layoutCache.get(floorId);
  const L = FLOOR_LAYOUTS[floorId];
  if (!L) throw new Error(`floorLayouts 没有楼层 ${floorId}`);
  const outline = L.outline.map((p) => toWorld(floorId, p));
  const [acx, acz] = toWorld(floorId, [L.atrium.cx, L.atrium.cz]);
  const view = {
    id: floorId,
    name: L.name,
    source: L.source,
    note: L.note,
    outline,
    atrium: { cx: acx, cz: acz, rx: L.atrium.rx, rz: L.atrium.rz },
    // 楼板补板：入口大堂（building.js 显式登记）+ 伸出轮廓的契约点位（registerPoints 登记）
    patches: [
      ...(GROUND_PATCHES || []).filter((p) => p.floor === floorId).map((p) => ({ ...p, evidence: p.evidence || 'fit' })),
      ...(pointPatches.get(floorId) || []),
    ],
    islands: (L.islands || []).map((isl) => ({
      name: isl.name,
      evidence: isl.evidence || 'guide',
      polygon: isl.polygon.map((p) => toWorld(floorId, p)),
    })),
    corridors: (L.corridors || []).map((c) => ({
      width: c.width,
      loop: !!c.loop,
      points: c.points.map((p) => toWorld(floorId, p)),
    })),
    zones: (L.zones || []).map((zn) => ({
      type: zn.type,
      name: zn.name,
      evidence: zn.evidence || 'guide',
      polygon: zn.polygon.map((p) => toWorld(floorId, p)),
    })),
    shops: L.shops.map((s, i) => {
      const [cx, cz] = toWorld(floorId, [s.x, s.z]);
      const [nx, nz] = FACE_NORMAL[s.face] || [0, 1];
      // w 沿正面（面宽），d 沿进深：n/s 朝向的面宽沿 x，e/w 朝向的面宽沿 z
      const alongX = s.face === 'n' || s.face === 's';
      const poly = Array.isArray(s.polygon)
        ? s.polygon.map((p) => toWorld(floorId, p))
        : rectPolygon(cx, cz, alongX ? s.w : s.d, alongX ? s.d : s.w);
      return {
        idx: i,
        name: s.name,
        unit: s.unit || null,
        face: s.face,
        x: cx,
        z: cz,
        w: s.w,
        d: s.d,
        height: s.height || FLOOR_H - 1,
        evidence: s.evidence || 'guide',
        poly,
        normal: [nx, nz],
        facePoint: [cx + nx * (s.d / 2), cz + nz * (s.d / 2)],
      };
    }),
  };
  layoutCache.set(floorId, view);
  return view;
}

export function clearLayoutCache() {
  layoutCache.clear();
}

/**
 * 垂直核优先：背景铺位的矩形若框住了扶梯/电梯核（或入口大堂落点），把朝核的一侧切掉让位。
 * 判读的铺位矩形是目测框的，本来就会把真实的扶梯位置框进去；挪核会让各层扶梯对不上。
 * 返回切让后的多边形；若剩余面积不足原面积的 35%，返回 null（这家店宁可不在这一层画）。
 * 切口离核 CORE_CLEAR 米。
 */
const CORE_CLEAR = 1.3;

export function cutForCores(poly, floorId) {
  const reserved = [];
  for (const c of VERTICAL_CORES) {
    if (!c.floors.includes(floorId)) continue;
    if (c.type === 'elevator') {
      reserved.push([c.x - 1.6, c.x + 1.6, c.z - 1.6, c.z + 1.6]);
      continue;
    }
    // 扶梯：落脚平台 + 斜升段（方向 core.dir，长度 ESCALATOR_RUN）都要留出来
    const [dx, dz] = c.dir || [1, 0];
    const ex = c.x + dx * ESCALATOR_RUN;
    const ez = c.z + dz * ESCALATOR_RUN;
    reserved.push([
      Math.min(c.x, ex) - CORE_CLEAR, Math.max(c.x, ex) + CORE_CLEAR,
      Math.min(c.z, ez) - CORE_CLEAR, Math.max(c.z, ez) + CORE_CLEAR,
    ]);
  }
  for (const e of ENTRANCES) {
    if (e.floor === floorId) reserved.push([e.inside.x - 1.5, e.inside.x + 1.5, e.inside.z - 1.5, e.inside.z + 1.5]);
  }
  // 契约点位优先于背景铺位：点位体块本身 + 门脸正前方 5m 的通道都算保留区。
  // 否则会出现「巴奴的门被另一家背景铺位堵死」——两套判读坐标打架时，权威的一方是 stores.json。
  for (const s of pointsByFloor.get(floorId) || []) {
    const u = pointUnit(s, getLayout(floorId));
    const xs = u.poly.map((p) => p[0]);
    const zs = u.poly.map((p) => p[1]);
    reserved.push([Math.min(...xs) - 0.3, Math.max(...xs) + 0.3, Math.min(...zs) - 0.3, Math.max(...zs) + 0.3]);
    const [fx, fz] = u.facePoint;
    const [nx, nz] = u.normal;
    const ex = fx + nx * 5;
    const ez = fz + nz * 5;
    const hw = (nx !== 0 ? u.d : u.w) / 2 + 0.5; // 通道宽度 = 面宽
    reserved.push([
      Math.min(fx, ex) - (nx !== 0 ? 0 : hw), Math.max(fx, ex) + (nx !== 0 ? 0 : hw),
      Math.min(fz, ez) - (nz !== 0 ? 0 : hw), Math.max(fz, ez) + (nz !== 0 ? 0 : hw),
    ]);
  }
  const full = Math.abs(polygonArea(poly));
  let cur = poly;
  for (const [rx0, rx1, rz0, rz1] of reserved) {
    const xs = cur.map((p) => p[0]);
    const zs = cur.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const z0 = Math.min(...zs);
    const z1 = Math.max(...zs);
    const overlaps = rx0 < x1 - 0.05 && rx1 > x0 + 0.05 && rz0 < z1 - 0.05 && rz1 > z0 + 0.05;
    if (!overlaps) continue;
    // 四种切法：去掉与保留区相交的那一侧，保留面积最大的一块
    const cands = [
      clampRect(x0, Math.min(x1, rx0 - 0.2), z0, z1),
      clampRect(Math.max(x0, rx1 + 0.2), x1, z0, z1),
      clampRect(x0, x1, z0, Math.min(z1, rz0 - 0.2)),
      clampRect(x0, x1, Math.max(z0, rz1 + 0.2), z1),
    ].filter(Boolean);
    if (!cands.length) return null;
    let next = cands[0];
    for (const c of cands) if (Math.abs(polygonArea(c)) > Math.abs(polygonArea(next))) next = c;
    cur = next;
  }
  return Math.abs(polygonArea(cur)) >= full * 0.35 ? cur : null;
}

function clampRect(x0, x1, z0, z1) {
  if (x1 - x0 < 0.8 || z1 - z0 < 0.8) return null;
  return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
}

/**
 * 铺位多边形是否整块落在楼板的**外沿之内**（四角 + 四边中点 + 中心九点采样）。
 * 判读的铺位矩形是目测框出来的，贴外墙的一排常常有角伸到轮廓外——画出来就是一只盒子悬在楼外。
 * 只看外沿，不看中庭：中庭边上的铺位矩形本来就会压过洞口（判读误差，见 skippedInAtrium 规则），
 * 那是 #106 正交图要修的事，不在这里硬收——硬收会把沿中庭一圈的店全剔掉。
 */
export function polyInsideFootprint(poly, floorId) {
  const L = getLayout(floorId);
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const pts = [...poly];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    pts.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  }
  pts.push([cx, cz]);
  return pts.every(([x, z]) => pointInPolygon(x, z, L.outline)
    || L.patches.some((p) => pointInPolygon(x, z, p.polygon))
    || L.islands.some((isl) => pointInPolygon(x, z, isl.polygon)));
}

/** 九点都在楼板上、且不在中庭洞里（比 polyInsideFootprint 严一档，用于验收断言）。 */
export function polyOnSlab(poly, floorId) {
  return polyInsideFootprint(poly, floorId) && poly.every(([x, z]) => !inAtriumHole(x, z, floorId));
}

/**
 * 把铺位收进楼板外沿：先按包围盒中心等比内收，收不下再朝楼板内侧平移（步长 0.5m，最多 10m）。
 * 为什么允许平移：判读的外轮廓偏小，南侧一整排铺位（17 家，如 Prada / FILA / 李宁）落在
 * 「轮廓与外墙之间的空带」里——它们的店心本来就在楼板外，靠缩小永远收不进来。
 * 背景铺位是示意几何（不像 stores.json 的契约坐标那样权威），平移 1–3m 不改变「在哪一层、朝哪边」，
 * 比让它们悬空或整排不画都更接近现场。平移量写进报告（shift），正交图到位后归零。
 * 但调整有上限：缩到 60% 以下或要挪 5m 以上，说明这家店与判读轮廓根本对不上，
 * 宁可这一家不画（与 skippedInAtrium / skippedForCore 同一处置），也不硬掰成一个小盒子。
 * @returns {{poly:number[][], scale:number, shift:number}|null}
 */
export function fitToSlab(poly, floorId, { minScale = 0.6, maxShift = 5, step = 0.5 } = {}) {
  if (polyInsideFootprint(poly, floorId)) return { poly, scale: 1, shift: 0 };
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;

  for (let s = 0.98; s >= minScale - 1e-9; s -= 0.02) {
    const cand = poly.map(([x, z]) => [cx + (x - cx) * s, cz + (z - cz) * s]);
    if (polyInsideFootprint(cand, floorId)) return { poly: cand, scale: s, shift: 0 };
  }

  // 平移方向按「朝中庭一侧」优先：外墙那一排要往楼里挪，不是往外挪。
  const a = getLayout(floorId).atrium;
  const inward = Math.atan2(a.cz - cz, a.cx - cx);
  const dirs = [];
  for (let k = 0; k < 16; k++) {
    const ang = inward + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
    dirs.push([Math.cos(ang), Math.sin(ang)]);
  }
  for (let r = step; r <= maxShift + 1e-9; r += step) {
    for (const [dx, dz] of dirs) {
      const cand = poly.map(([x, z]) => [x + dx * r, z + dz * r]);
      if (!pointInPolygon(cx + dx * r, cz + dz * r, getLayout(floorId).outline)) continue;
      if (inAtriumHole(cx + dx * r, cz + dz * r, floorId)) continue;
      if (polyInsideFootprint(cand, floorId)) return { poly: cand, scale: 1, shift: r };
    }
  }
  return null;
}

/**
 * 点是否站在某层楼板上：在外轮廓内（或补板/岛台上）、且不在中庭洞里。
 * margin > 0 把中庭洞等效扩大（第一人称留安全余量）；对轮廓不外扩。
 * 第一人称靠它防掉楼、防走进中庭——A08 判据。
 */
export function isOnSlab(x, z, floorId, margin = 0) {
  const L = getLayout(floorId);
  const inAtrium = inAtriumHole(x, z, floorId, margin);
  if (!inAtrium && pointInPolygon(x, z, L.outline)) return true;
  if (L.patches.some((p) => pointInPolygon(x, z, p.polygon))) return true;
  if (L.islands.some((isl) => pointInPolygon(x, z, isl.polygon))) return true;
  return false;
}

export function inAtriumHole(x, z, floorId, margin = 0) {
  const a = getLayout(floorId).atrium;
  const dx = (x - a.cx) / (a.rx + margin);
  const dz = (z - a.cz) / (a.rz + margin);
  return dx * dx + dz * dz < 1;
}

/**
 * 契约点位的落位单元：**几何迁就坐标，而不是坐标迁就布局**。
 * data/stores.json 的 x/z 是文档规定的权威值（CONTRACTS §二：绝不改写）。
 * 做法：以 (x,z) 为中心切一块矩形；面宽进深与朝向取布局里同名/同铺位号的店，
 * 取不到就取朝中庭方向的通用尺寸。
 */
export function pointUnit(store, layout) {
  const matched = matchLayoutShop(store, layout);
  const w = matched ? matched.w : 5;
  const d = matched ? matched.d : 5;
  const face = matched ? matched.face : faceTowardAtrium(store.x, store.z, layout);
  const [nx, nz] = FACE_NORMAL[face];
  const alongX = face === 'n' || face === 's';
  return {
    storeId: store.id,
    name: store.name,
    category: store.category,
    face,
    x: store.x,
    z: store.z,
    w,
    d,
    poly: rectPolygon(store.x, store.z, alongX ? w : d, alongX ? d : w),
    normal: [nx, nz],
    facePoint: [store.x + nx * (d / 2), store.z + nz * (d / 2)],
    matched: matched ? matched.name : null,
    rotY: Math.atan2(nx, nz),
  };
}

const normName = (s) => String(s || '').toLowerCase().replace(/[\s·・\-'’]/g, '');

export function matchLayoutShop(store, layout) {
  const n = normName(store.name);
  // 先按铺位号对（最硬），再按店名互相包含
  if (store.unit) {
    const byUnit = layout.shops.find((s) => s.unit && s.unit === store.unit);
    if (byUnit) return byUnit;
  }
  return layout.shops.find((s) => {
    const m = normName(s.name);
    return m.length >= 2 && n.length >= 2 && (n.includes(m) || m.includes(n));
  }) || null;
}

function faceTowardAtrium(x, z, layout) {
  const dx = layout.atrium.cx - x;
  const dz = layout.atrium.cz - z;
  return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'e' : 'w') : (dz > 0 ? 's' : 'n');
}

/**
 * 楼板补板：契约点位的单元体若伸到轮廓外，在该点位脚下补一块板。
 * 判读布局与契约点位是同一块导览牌的两次独立判读，量化上对不上（见 building.js REGISTRATION 注释），
 * 已知 s01 / s05 / s09 会伸出。不补板它们就悬空；补板范围 = 该单元外扩 0.8m，显式可查。
 */
export function slabPatchesFor(points, layout) {
  const out = [];
  for (const s of points) {
    if (s.floor !== layout.id) continue;
    const unit = pointUnit(s, layout);
    const outside = unit.poly.some(([x, z]) => !pointInPolygon(x, z, layout.outline));
    if (!outside) continue;
    out.push({
      name: `点位 ${s.id} 补板`,
      storeId: s.id,
      evidence: 'fit',
      polygon: expandPolygon(unit.poly, 0.8),
      note: '契约点位坐标伸出判读轮廓，为承接点位补板；待 2–8F 正交图校正后移除',
    });
  }
  return out;
}

export { VERTICAL_CORES, nearestCore };
