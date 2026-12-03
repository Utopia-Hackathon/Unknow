#!/usr/bin/env node
/**
 * 校验 data/plans/f{1..8}/plan.json 的 corridors 字段（遗留 5，Issue #141）
 *
 * 判据：
 *   1. corridors 存在，且 cell / mainAreaM2 / coverage / polys / doors 齐全；
 *   2. 主走廊覆盖率 ≥ 0.95（自由空间里 95% 以上属于同一连通域，才能「走得通」）；
 *   3. polys 非空，且至少一个多边形面积 > 5 m²；
 *   4. 每个 unit 块都有 door（ok=true）；
 *   5. 所有 door 点都落在楼板包络（所有块外接框外扩 1m）之内。
 *
 * 纯 Node 标准库。缺失 corridors 记 SKIP（未做不判失败）。
 */
import fs from 'node:fs';

const FLOORS = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
let problems = [];
let checked = 0;
let skipped = 0;

const area = (poly) => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
};

for (const f of FLOORS) {
  const p = `data/plans/${f}/plan.json`;
  if (!fs.existsSync(p)) { skipped++; continue; }
  let j;
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { problems.push(`${f}: plan.json 解析失败 ${e.message}`); continue; }
  const c = j.corridors;
  if (!c) { skipped++; continue; }
  checked++;

  for (const k of ['cell', 'mainAreaM2', 'coverage', 'polys', 'doors']) {
    if (c[k] === undefined || c[k] === null) problems.push(`${f}: corridors 缺 ${k}`);
  }
  if (typeof c.coverage === 'number' && c.coverage < 0.95) {
    problems.push(`${f}: 主走廊覆盖率 ${c.coverage} < 0.95（自由空间被切断，走不通）`);
  }
  if (!Array.isArray(c.polys) || !c.polys.length) {
    problems.push(`${f}: corridors.polys 为空`);
  } else {
    const big = c.polys.filter((q) => area(q) > 5).length;
    if (!big) problems.push(`${f}: 没有面积 > 5 m² 的走廊面`);
  }
  const units = (j.blocks || []).filter((b) => b.kind === 'unit');
  const doorMap = new Map((c.doors || []).map((d) => [d.unit, d]));
  for (const u of units) {
    const d = doorMap.get(u.id);
    if (!d) { problems.push(`${f}: unit ${u.id} 无 door 记录`); continue; }
    if (!d.ok || !d.door) problems.push(`${f}: unit ${u.id} 门口未落到主走廊`);
  }
  // door 是否在包络内
  const xs = [], ys = [];
  for (const b of j.blocks || []) for (const [x, y] of b.outer) { xs.push(x); ys.push(y); }
  const x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1;
  const y0 = Math.min(...ys) - 1, y1 = Math.max(...ys) + 1;
  for (const d of c.doors || []) {
    if (!d.door) continue;
    const [x, y] = d.door;
    if (x < x0 || x > x1 || y < y0 || y > y1) problems.push(`${f}: ${d.unit} 的 door 落在楼板外 (${x},${y})`);
  }
  console.log(
    `${f}: 覆盖率 ${c.coverage}｜走廊面 ${c.polys.length}｜门口 ${(c.doors || []).filter((d) => d.ok).length}/${units.length}`,
  );
}

if (!checked) {
  console.log(`[SKIP] 没有可校验的 corridors（${skipped} 层未做），按未开工处理`);
  process.exit(0);
}

if (problems.length) {
  console.error(`\n[FAIL] ${problems.length} 项违规：`);
  for (const p of problems.slice(0, 30)) console.error('  ' + p);
  process.exit(1);
}
console.log(`\n[OK] 走廊动线：${checked} 层全部合规（覆盖率/连通域/门口齐全）`);
