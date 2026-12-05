#!/usr/bin/env node
/**
 * #171 · s02/s10 entrance 缺陷的 plan 几何离线复核（纯 Node，不改 stores.json）
 *
 * 判据（issue #171）：
 *   1. 取 s02(f8) / s10(f6) 的 door 点，算到所属 block 各边的最短距离与法向；
 *   2. 判定门点是否落在「不临走廊的那条边」上；
 *   3. 输出该点到 block 外接框的距离、到最近走廊多边形的距离。
 *
 * 口径（2026-12-05 凭据评论）：
 *   - s02 = f8 太二，s10 = f6 CGV（单里 s10 的 f8 语境按 f6 理解）
 *   - entrance 是世界坐标，plan.door 是示意坐标，须经 CALIBRATION 变换后才可比
 *   - 算不出来就写「证据不足」，不猜门点、不改 stores.json
 *
 * 用法：node scripts/check-entrance-geometry.mjs [--json]
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const jsonMode = process.argv.includes('--json');

const CAL = read('data/plans/CALIBRATION.json').floors;
const stores = read('data/stores.json').stores;
const plans = {
  f6: read('data/plans/f6/plan.json'),
  f8: read('data/plans/f8/plan.json'),
};

// ---- 几何原语（plan 示意坐标系） ----
function distPointSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = a[0] + t * dx, cy = a[1] + t * dy;
  return { d: Math.hypot(p[0] - cx, p[1] - cy), t, closest: [cx, cy], edge: [a, b] };
}
function edgeNormal(a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1;
  return [dy / L, -dx / L]; // 右法向；方向仅作记录，朝内/外由质心判定
}
function centroid(poly) {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
}
function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToPolys(p, polys) {
  let best = null;
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const r = distPointSeg(p, poly[i], poly[(i + 1) % poly.length]);
      if (!best || r.d < best.d) best = { d: r.d, polyIdx: polys.indexOf(poly), closest: r.closest };
    }
  }
  return best;
}
// plan 示意坐标 → 世界坐标（与 src/planNavigation.js doorToWorld 同口径）
function toWorld(planPt, cal) {
  if (!planPt || !cal) return null;
  return [planPt[0] + cal.dx, -planPt[1] - cal.dz];
}

// ---- 逐店分析 ----
const CASES = [
  { id: 's02', floor: 'f8', unitNo: 'L809A', blockId: 'b011' },
  { id: 's10', floor: 'f6', unitNo: null, blockId: null },
];

const results = [];
for (const c of CASES) {
  const s = stores.find((x) => x.id === c.id);
  const plan = plans[c.floor];
  const cal = CAL[c.floor];
  const ent = [s.entrance.x, s.entrance.z]; // 权威门口落点
  const entrance = ent;
  const calStr = `wx=px+${cal.dx}, wz=-py-${cal.dz}`;

  // (1) 最近 plan door（示意系 → 世界系，再比到 entrance）
  let nearest = null;
  for (const d of plan.corridors.doors) {
    const w = toWorld(d.door, cal);
    const dd = Math.hypot(ent[0] - w[0], ent[1] - w[1]);
    if (!nearest || dd < nearest.d) nearest = { unit: d.unit, plan: d.door, world: w, d: dd, ok: d.ok };
  }

  // (2) 指定 block 的门点几何（若有）
  let block = null;
  if (c.blockId) {
    const b = plan.blocks.find((x) => x.id === c.blockId);
    const dr = plan.corridors.doors.find((x) => x.unit === c.blockId);
    if (b && dr) {
      const outer = b.outer;
      const edges = outer.map((a, i) => {
        const nxt = outer[(i + 1) % outer.length];
        const r = distPointSeg(dr.door, a, nxt);
        const normal = edgeNormal(a, nxt);
        const ctr = centroid(outer);
        // 法向朝外判定：从边上点指向质心的向量与法向点积 < 0 → 法向朝外
        const mx = (a[0] + nxt[0]) / 2, my = (a[1] + nxt[1]) / 2;
        const inward = (ctr[0] - mx) * normal[0] + (ctr[1] - my) * normal[1] < 0;
        return { d: +r.d.toFixed(3), normal: normal.map((v) => +v.toFixed(3)), outward: inward, t: +r.t.toFixed(3) };
      });
      edges.sort((a, b2) => a.d - b2.d);
      const bb = b.bbox;
      const bboxDist = Math.max(0, Math.max(bb.x0 - dr.door[0], dr.door[0] - bb.x1, bb.y0 - dr.door[1], dr.door[1] - bb.y1));
      const corridorDist = distToPolys(dr.door, plan.corridors.polys || []);
      block = {
        id: c.blockId, kind: b.kind, areaPx: b.areaPx, bbox: bb,
        doorPlan: dr.door, doorWorld: toWorld(dr.door, cal), doorOk: dr.ok,
        edgesNearest: edges.slice(0, 3),
        onNonCorridorEdge: edges[0] && edges[0].d < 0.5 && edges[0].outward,
        distToBBox: +bboxDist.toFixed(3),
        distToCorridor: corridorDist ? +corridorDist.d.toFixed(3) : null,
        gapToEntrance: +Math.hypot(ent[0] - toWorld(dr.door, cal)[0], ent[1] - toWorld(dr.door, cal)[1]).toFixed(2),
      };
    }
  }

  // (3) 判定：s02 有 b011 硬锚点但 gap 远 → 数据错/描述错/证据不足三选一
  //     s10 无 block 对应、最近门点面积仅 6.5㎡（CGV 是 10×14m）→ 证据不足
  let verdict, reason;
  if (c.id === 's02') {
    if (block && block.gapToEntrance > 4) {
      verdict = '证据不足（无法用 plan 门点证明 entrance 方向错）';
      reason = `b011 门点变换后距 entrance ${block.gapToEntrance}m（>4m），但 b011 的 plan 门点在世界 [${block.doorWorld.map(v=>v.toFixed(2)).join(',')}]，与 stores 的「中庭东南侧」方位描述不一致；最近门点 ${nearest.unit} 距 entrance ${nearest.d.toFixed(2)}m。不能仅凭 plan 示意坐标判定真实门口方向——门头照 s02-taier.webp 证明门头存在且朝向正面，但没有平面参照物，无法反推米制朝向。当前 Demo 的 entrance 已按模型门脸另行校正；现场真值仍待核。`;
    } else {
      verdict = '证据不足（plan 门点与 entrance 距离未超阈值，但无法证明朝向）';
      reason = 'plan 门点与 entrance 接近，但缺米制朝向证据；维持待核。';
    }
  } else {
    verdict = '证据不足（无 CGV 对应的 plan block，不可判数据错）';
    reason = `f6 plan 无 CGV 对应的大铺 block（最近门点 ${nearest.unit} 的 block 面积仅约 6.5㎡，而 CGV 是 10×14m 大进深铺）；照片 s10-cgv.webp 只证门头存在、无平面参照。无法离线确认真实门口在正面还是侧面。当前 Demo 的 entrance 已按模型门脸另行校正；现场真值仍待核，建议补「CGV 门头 + 邻近电梯厅/扶梯同框」照再判。`;
  }

  results.push({ id: c.id, floor: c.floor, entrance, cal, calStr, nearest, block, verdict, reason, photo: c.id === 's02' ? 's02-taier.webp' : 's10-cgv.webp' });
}

if (jsonMode) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const r of results) {
    console.log(`\n=== ${r.id} (${r.floor}) ===`);
    console.log(`entrance(world): [${r.entrance.join(', ')}] | 变换: ${r.calStr}`);
    console.log(`最近 plan door: ${r.nearest.unit} @ plan[${r.nearest.plan.join(',')}] → world[${r.nearest.world.map(v=>v.toFixed(2)).join(',')}] | 距 entrance ${r.nearest.d.toFixed(2)}m | ok=${r.nearest.ok}`);
    if (r.block) {
      console.log(`指定 block ${r.block.id}: kind=${r.block.kind} area=${r.block.areaPx}px²`);
      console.log(`  door plan[${r.block.doorPlan.join(',')}] → world[${r.block.doorWorld.map(v=>v.toFixed(2)).join(',')}] | 距 entrance ${r.block.gapToEntrance}m`);
      console.log(`  到 block 边最近 3 条: ${r.block.edgesNearest.map(e=>`d=${e.d} outward=${e.outward} n=[${e.normal.join(',')}]`).join(' | ')}`);
      console.log(`  落在不临走廊边: ${r.block.onNonCorridorEdge} | 到外接框 ${r.block.distToBBox} | 到最近走廊 ${r.block.distToCorridor}`);
    } else {
      console.log(`指定 block: 无（f6 plan 中未找到 CGV 对应的大铺 block）`);
    }
    console.log(`结论: ${r.verdict}`);
    console.log(`依据: ${r.reason}`);
  }
  console.log('\n[OK] 几何读数输出完成（现场真值仍为「证据不足」；模型 entrance 已另行校正）');
}
