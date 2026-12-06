// 新页（/）导览的几何纯函数（#147 第 2 步 · 路 B「plan 坐标自足」，2026-12-03，C）
//
// A 在 #147 口径更新（13:25 / 14:24）里把方向从「plan ↔ stores 相似变换」改成路 B：
// 新房 3D 的店铺几何来自 plan.json 的 blocks，stores.json 的示意坐标从未进入场景，
// 所以导览不该依赖 stores，更不该拿示意值硬凑锚点。路 B 只用 plan.json + CALIBRATION。
//
// 本模块只做几何与匹配，不碰 three 场景、不碰相机，便于 Node 单测与探针复用。
// 四段口径逐条对应：
//   1. doorToWorld        —— wx = px + dx; wz = -py - dz（与 buildPlanFloors 一致）
//   2. snapToWalkable     —— isWalkable 不过就环形搜 ≤1.5m / 0.15m 步长
//   3. filterRouteNodes   —— 走廊面只能当引导，每个节点过 isWalkable，过不了就吸附/丢弃
//   4. buildCrossFloorRoute —— 层间走折线，落点仍走第 1 步的变换，相机 y 连续不跳变
//
// 数据待补一律返回 ok:false / null，绝不硬落坐标。

import { isWalkable, floorBaseY } from './planScene.js';
import { findWalkRoute, WALK_MARGIN } from './planWalking.js';

/** 门口点 plan(x,y) → 世界(x,z)。dz 取减号，与 buildPlanFloors 里 shop.position 的 -dz 一致。 */
export function doorToWorld(door, align = {}) {
  if (!Array.isArray(door) || door.length < 2) return null;
  const px = Number(door[0]);
  const py = Number(door[1]);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  return [px + (Number(align?.dx) || 0), -py - (Number(align?.dz) || 0)];
}

/**
 * 门口点吸附到可走位置。
 * @returns {{x:number,z:number,distance:number|null,ok:boolean}}
 *          ok=false 时保留原坐标但 distance=null，调用方必须标「数据待补」，不得硬落。
 */
export function snapToWalkable(model, floorId, x, z, {
  margin = 0.35, step = 0.15, maxRadius = 1.5, spokes = 16,
} = {}) {
  if (isWalkable(model, floorId, x, z, margin)) return { x, z, distance: 0, ok: true };
  for (let r = step; r <= maxRadius + 1e-9; r += step) {
    for (let i = 0; i < spokes; i += 1) {
      const a = (i / spokes) * Math.PI * 2;
      const nx = x + Math.cos(a) * r;
      const nz = z + Math.sin(a) * r;
      if (isWalkable(model, floorId, nx, nz, margin)) return { x: nx, z: nz, distance: r, ok: true };
    }
  }
  return { x, z, distance: null, ok: false };
}

export function planShopBlocks(plan, names = {}) {
  return Object.entries(names || {}).filter(([id, meta]) => meta?.name?.trim() && (
    meta.kind === 'shop' ||
    (meta.kind === 'unknown' && plan?.blocks?.some((block) => block.id === id && block.kind === 'unit'))
  ));
}

/** 优先匹配铺位号和精确店名。多个地块同分时保留歧义。 */
export function matchStoreToBlock(store, names, plan) {
  const sname = String(store?.name || '').trim();
  if (!sname) return null;
  const unitNo = String(store?.unitNo || '').trim().toUpperCase();
  const blockId = String(store?.blockId || '').trim();
  if (blockId && names?.[blockId]?.name?.trim()) {
    return {
      id: blockId,
      name: String(names[blockId].name).trim(),
      score: 5,
      unitNo: names[blockId].unitNo || null,
      ambiguous: false,
      ties: [blockId],
    };
  }
  const hits = [];
  for (const [id, meta] of planShopBlocks(plan, names)) {
    const n = String(meta?.name || '').trim();
    if (!n) continue;
    let score = 0;
    if (unitNo && String(meta.unitNo || '').trim().toUpperCase() === unitNo) score = 4;
    else if (sname === n) score = 3;
    else if (n.length >= 2 && sname.includes(n)) score = 2;
    else if (sname.length >= 2 && n.includes(sname)) score = 1;
    if (score) hits.push({ id, name: n, score, unitNo: meta.unitNo || null });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const best = hits[0];
  const ties = hits.filter((h) => h.score === best.score);
  return { ...best, ambiguous: ties.length > 1, ties: ties.map((h) => h.id) };
}

/**
 * 从走廊面里挑一个可走的锚点，作为入口起点 / 层间换乘点。
 * 取值来自 corridors.polys 的真实顶点（不是编坐标）；prefer='south' 取 plan y 最大（图下方=南），
 * prefer='center' 取离走廊质心最近。找不到可走点返回 null。
 * source/note 随结果返回，UI 与证据要如实标注取值依据。
 */
export function corridorAnchor(model, floorId, plan, align = {}, { prefer = 'center' } = {}) {
  const polys = plan?.corridors?.polys || [];
  const cand = [];
  for (const poly of polys) {
    for (const p of poly) {
      const w = doorToWorld(p, align);
      if (w) cand.push(w);
    }
  }
  if (!cand.length) return null;
  const cx = cand.reduce((s, p) => s + p[0], 0) / cand.length;
  const cz = cand.reduce((s, p) => s + p[1], 0) / cand.length;
  // plan y 向下 → 世界 z = -py，南边（py 大）对应世界 z 小
  const scored = cand.map(([x, z]) => ({
    x, z,
    score: prefer === 'south' ? z - cz : -Math.hypot(x - cx, z - cz),
  }));
  scored.sort((a, b) => b.score - a.score);
  for (const c of scored) {
    const snap = snapToWalkable(model, floorId, c.x, c.z);
    if (!snap.ok) continue;
    return {
      x: snap.x, z: snap.z,
      source: 'plan.json corridors.polys 顶点',
      note: prefer === 'south'
        ? '取 1F 主走廊南缘可走点；门洞精确坐标待现场核'
        : '取主走廊近质心可走点，作为该层上行/下行折点',
    };
  }
  return null;
}

function modelFrontageCandidate(model, floorId, plan, align, block) {
  const poly = block.outer.map((point) => doorToWorld(point, align));
  const anchor = corridorAnchor(model, floorId, plan, align);
  if (!anchor) return null;
  const candidates = [];
  const distance = 0.55;
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.8) continue;
    for (const fraction of [0.25, 0.5, 0.75]) {
      for (const side of [-1, 1]) {
        const x = ax + (bx - ax) * fraction - side * (bz - az) * distance / length;
        const z = az + (bz - az) * fraction + side * (bx - ax) * distance / length;
        if (isWalkable(model, floorId, x, z, WALK_MARGIN)) candidates.push({ x, z });
      }
    }
  }
  candidates.sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z));
  return candidates.find((point) => findWalkRoute(model, floorId, anchor, point).length) ?? null;
}

/** 门口终点候选。顾客真实入口由现场资料单独确认。 */
export function doorTargetOf(model, floorId, plan, align, blockId, names = {}, { preferFrontage = false } = {}) {
  const block = (plan?.blocks || []).find((b) => b.id === blockId);
  const door = (plan?.corridors?.doors || []).find((d) => d.unit === blockId);
  let snap;
  let source = 'plan-door';
  if (!preferFrontage && door?.ok && door.door) {
    const w = doorToWorld(door.door, align);
    if (!w) return { ok: false, reason: '门口坐标非法' };
    snap = snapToWalkable(model, floorId, w[0], w[1]);
  }
  if (!snap?.ok) {
    const frontage = block && names[blockId]?.kind === 'shop' && names[blockId].name
      ? modelFrontageCandidate(model, floorId, plan, align, block) : null;
    if (!frontage) {
      return { ok: false, reason: snap ? '门口 1.5m 内没有可走位置' : '该块没有可用门口点' };
    }
    snap = frontage;
    source = 'model-frontage';
  }
  // 店铺质心（世界）：给镜头定朝向用，让镜头看向店面而不是贴脸站门口。
  const center = block?.centroid ? doorToWorld(block.centroid, align) : null;
  return {
    ok: true,
    x: snap.x, z: snap.z, y: floorBaseY(planIndex(plan)) + 0.08,
    floor: floorId,
    snapped: snap.distance ?? null,
    source,
    blockId,
    blockName: names?.[blockId]?.name || null,
    blockCenter: center,
  };
}

function planIndex(plan) {
  const n = Number(String(plan?.floor || '').replace(/^f/, ''));
  return Number.isInteger(n) && n >= 1 ? n - 1 : 0;
}

/**
 * 节点二次过滤：走廊面只能当引导，每个节点必须过 isWalkable。
 * 过不了就吸附；吸附不了就丢弃（不硬落、不造悬空节点）。
 */
export function filterRouteNodes(model, floorId, points, opts = {}) {
  const out = [];
  for (const p of points || []) {
    if (!p) continue;
    const snap = snapToWalkable(model, floorId, p.x, p.z, opts);
    if (!snap.ok) continue;
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - snap.x, last.z - snap.z) < 0.05) continue;
    out.push({ ...p, x: snap.x, z: snap.z });
  }
  return out;
}

/** 同层路径逐段检查楼板、洞口和店铺的净距。 */
export function buildSameFloorRoute(model, floorId, from, to) {
  return findWalkRoute(model, floorId, from, to);
}

/**
 * 跨层折线（第 4 条）：每层一个走廊锚点，相邻层之间是一段斜升。
 * 落点世界坐标已在 anchors 里走完第 1 步变换；层间靠 floorBaseY 连续插值，
 * 相机 y 单调上升、不切层、不传送，满足 A13-4 口径。
 */
export function buildCrossFloorRoute(model, anchors, fromFloorId, toFloorId) {
  const order = (id) => Number(String(id || '').replace(/^f/, '')) || 0;
  const a = order(fromFloorId);
  const b = order(toFloorId);
  if (!a || !b || a === b) return [];
  const dir = Math.sign(b - a);
  const pts = [];
  for (let f = a; dir > 0 ? f <= b : f >= b; f += dir) {
    const anchor = anchors[`f${f}`];
    if (!anchor) continue;
    pts.push({ x: anchor.x, z: anchor.z, y: floorBaseY(f - 1) + 0.08, floor: `f${f}`, note: anchor.note });
  }
  return pts;
}
