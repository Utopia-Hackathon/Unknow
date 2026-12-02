#!/usr/bin/env node
// 楼层对齐：把各层平面按「占地区域重叠度最大」平移到同一坐标系（D015 重建，2026-12-02，C）
//
// 为什么需要：各层 SVG 来自不同原图、各自归一化，包围盒中心并不等于建筑中心。
// 直接把包围盒中心叠在一起，层间会错位 2–6m（实测）。这里做一次二维互相关：
//   以 f1 为基准，把每层栅格化成 1m 占地图（unit + void = 楼板占用），
//   在 ±12m 内搜索平移量使与基准的 IoU 最大。
// 产物：data/plans/CALIBRATION.json（每层 dx/dz 与 IoU），planModel 建层时套用。
//
// 用法：node scripts/plan-align.mjs [--anchor f1] [--radius 12] [--cell 1]
// 边界：这是「尽量对上」的近似，不是实测放线。真实偏差等实测尺寸/放线图，±1m 内即可接受。

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const FLOORS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];

function parseArgs(argv) {
  const o = { anchor: 'f1', radius: 12, cell: 1 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--anchor') o.anchor = argv[++i];
    else if (argv[i] === '--radius') o.radius = Number(argv[++i]);
    else if (argv[i] === '--cell') o.cell = Number(argv[++i]);
  }
  return o;
}

function loadPlan(floor) {
  const p = join('data', 'plans', floor, 'plan.json');
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, 'utf8'));
}

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 栅格化：返回 { xs, zs, mask(Uint8Array), w, h }，坐标单位米（plan 坐标系，y 向下）
function rasterize(plan, cell) {
  const xs = plan.blocks.flatMap((b) => b.outer.map((p) => p[0]));
  const zs = plan.blocks.flatMap((b) => b.outer.map((p) => p[1]));
  const x0 = Math.min(...xs); const x1 = Math.max(...xs);
  const z0 = Math.min(...zs); const z1 = Math.max(...zs);
  const w = Math.ceil((x1 - x0) / cell) + 1;
  const h = Math.ceil((z1 - z0) / cell) + 1;
  const mask = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const z = z0 + (j + 0.5) * cell;
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) * cell;
      let hit = 0;
      for (const b of plan.blocks) {
        if (pointInPoly(x, z, b.outer)) {
          // 洞里的点不算占用
          hit = b.holes.some((hole) => pointInPoly(x, z, hole)) ? 0 : 1;
          if (hit) break;
        }
      }
      mask[j * w + i] = hit;
    }
  }
  return { xs, zs, mask, w, h, x0, z0 };
}

// 用「共享网格」比较：把两层栅格放到同一张 1m 网格上（各自带平移量）
function iouAt(A, B, shiftAPx, shiftBPx, cell, radiusPx) {
  // 在 A 的网格上，把 B 按 (shiftB - shiftA) 叠上来
  const dx = shiftBPx[0] - shiftAPx[0];
  const dz = shiftBPx[1] - shiftAPx[1];
  let inter = 0; let union = 0;
  for (let j = 0; j < A.h; j++) {
    for (let i = 0; i < A.w; i++) {
      const a = A.mask[j * A.w + i];
      const bi = i - dx; const bj = j - dz;
      const b = (bi >= 0 && bi < B.w && bj >= 0 && bj < B.h) ? B.mask[bj * B.w + bi] : 0;
      if (a || b) union += 1;
      if (a && b) inter += 1;
    }
  }
  void cell; void radiusPx;
  return union ? inter / union : 0;
}

function main() {
  const opt = parseArgs(process.argv.slice(2));
  const plans = {};
  for (const f of FLOORS) { const p = loadPlan(f); if (p) plans[f] = p; }
  const floors = Object.keys(plans);
  if (!floors.includes(opt.anchor)) { console.error('基准层不存在：', opt.anchor); process.exit(1); }

  const grids = {};
  for (const f of floors) grids[f] = rasterize(plans[f], opt.cell);

  const A = grids[opt.anchor];
  const R = Math.round(opt.radius / opt.cell);
  const out = { generatedAt: new Date().toISOString(), anchor: opt.anchor, cell: opt.cell, radius: opt.radius, floors: {} };

  for (const f of floors) {
    if (f === opt.anchor) { out.floors[f] = { dx: 0, dz: 0, iou: 1 }; continue; }
    const B = grids[f];
    let best = { dx: 0, dz: 0, iou: -1 };
    // 初始对齐：让两层的质心重合（用占用像素质心）
    const cen = (G) => {
      let sx = 0; let sz = 0; let n = 0;
      for (let j = 0; j < G.h; j++) for (let i = 0; i < G.w; i++) if (G.mask[j * G.w + i]) { sx += i; sz += j; n += 1; }
      return n ? [sx / n, sz / n] : [G.w / 2, G.h / 2];
    };
    const ca = cen(A); const cb = cen(B);
    const baseDx = Math.round(ca[0] - cb[0]);
    const baseDz = Math.round(ca[1] - cb[1]);
    for (let dz = baseDz - R; dz <= baseDz + R; dz++) {
      for (let dx = baseDx - R; dx <= baseDx + R; dx++) {
        const v = iouAt(A, B, [0, 0], [dx, dz], opt.cell, R);
        if (v > best.iou) best = { dx, dz, iou: v };
      }
    }
    // 换回米：B 需要平移 (dx,dz) 个格子，另加两层原点差
    const ox = (B.x0 - A.x0); // 两层 plan 原点差（米）
    const oz = (B.z0 - A.z0);
    out.floors[f] = {
      dx: Math.round((best.dx * opt.cell - ox) * 100) / 100,
      dz: Math.round((best.dz * opt.cell - oz) * 100) / 100,
      iou: Math.round(best.iou * 1000) / 1000,
    };
    console.log(f, 'dx', out.floors[f].dx, 'dz', out.floors[f].dz, 'IoU', out.floors[f].iou);
  }

  // 归一：让平均偏移为 0，避免整体漂移（锚点也参与平摊）
  const list = Object.entries(out.floors);
  const mx = list.reduce((s, [, v]) => s + v.dx, 0) / list.length;
  const mz = list.reduce((s, [, v]) => s + v.dz, 0) / list.length;
  for (const [, v] of list) { v.dx = Math.round((v.dx - mx) * 100) / 100; v.dz = Math.round((v.dz - mz) * 100) / 100; }

  const file = join('data', 'plans', 'CALIBRATION.json');
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log('→', file);
  const am = list.reduce((s, [, v]) => s + v.iou, 0) / list.length;
  console.log('平均 IoU（含锚点 1.0）：', am.toFixed(3));
}

main();
