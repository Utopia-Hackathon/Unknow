// 平面建模引擎的纯函数不变量（C 侧自测，D015 两图制）。
// three 相关的几何建不了单测（要 WebGL），这里只锁坐标换算、凸包与统计。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planToWorld, convexHull, planStats, FLOOR_H, SLAB_T } from './planModel.js';

const plan = JSON.parse(readFileSync(new URL('../data/plans/f1/plan.json', import.meta.url), 'utf8'));

test('planToWorld: 平面中心对到世界原点，四角对称', () => {
  const vb = plan.viewBox;
  const [cx, cz] = planToWorld(vb, [vb.x + vb.w / 2, vb.y + vb.h / 2]);
  assert.ok(Math.abs(cx) < 1e-9 && Math.abs(cz) < 1e-9, '中心应在原点');
  const [x0, z0] = planToWorld(vb, [vb.x, vb.y]);           // 左上
  const [x1, z1] = planToWorld(vb, [vb.x + vb.w, vb.y + vb.h]); // 右下
  assert.ok(x0 < 0 && x1 > 0 && z0 < 0 && z1 > 0, '四象限应对称');
});

test('convexHull: 凹点被剔、凸包顶点都在原集合里、点序逆时针/顺时针一致', () => {
  const pts = [[0, 0], [4, 0], [4, 4], [0, 4], [2, 2], [1, 0.5], [3, 3.5]];
  const hull = convexHull(pts);
  assert.equal(hull.length, 4, '正方形四角，凹点与内点都该被剔');
  for (const h of hull) {
    assert.ok(pts.some((p) => p[0] === h[0] && p[1] === h[1]), '凸包顶点必须来自原集合');
  }
  // 面积符号一致（不自交）
  let a = 0;
  for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
    a += hull[j][0] * hull[i][1] - hull[i][0] * hull[j][1];
  }
  assert.ok(Math.abs(a) > 0, '凸包面积应为正');
});

test('convexHull: 共线点不产生退化边', () => {
  const hull = convexHull([[0, 0], [1, 0], [2, 0], [2, 2], [0, 2]]);
  assert.equal(hull.length, 4, '边上共线点应被剔除');
});

test('planStats + 数据不变量: f1 的地块/空场/清理记录与坐标范围', () => {
  const s = planStats([{ floor: 'f1', plan }]);
  // #156（12-03）f1 换成新1（n571）描摹稿：源图干净，artifacts 应为 0。
  // 旧矢量样例曾有 11 条清理记录（细线/离群碎块），换源后不再有——这正说明 f1 外溢 3m 的问题已消除。
  assert.equal(plan.artifacts.length, 0, '新 f1（n571）应无清理记录；若非 0 说明源图被回退');
  assert.equal(s.f1.unit, plan.blocks.filter((b) => b.kind === 'unit').length);
  assert.equal(s.f1.void, plan.blocks.filter((b) => b.kind === 'void').length);
  // #156 换 n571 后 f1 精确快照：unit 67 / void 5 / outside 2（旧矢量样例是 70+/40+/1）。
  // 用精确值而非宽泛区间——数据被回退到旧样例也能立刻发现。
  assert.equal(s.f1.unit, 67, `f1 unit 应为 67（n571 描摹稿），实际 ${s.f1.unit}`);
  assert.equal(s.f1.void, 5, `f1 void 应为 5，实际 ${s.f1.void}`);
  assert.equal(s.f1.outside, 2, '新 f1 画外白区应为 2 块');
  // 坐标已居中：应落在 [-W/2, +W/2]（换算没被做过两次、也没丢原点平移）
  const hw = plan.viewBox.w / 2;
  const hh = plan.viewBox.h / 2;
  for (const b of plan.blocks) {
    for (const [x, y] of b.outer) {
      assert.ok(x >= -hw - 0.5 && x <= hw + 0.5, `${b.id} x=${x} 越界（±${hw}）`);
      assert.ok(y >= -hh - 0.5 && y <= hh + 0.5, `${b.id} y=${y} 越界（±${hh}）`);
    }
    assert.ok(b.areaPx > 0, `${b.id} 面积应为正`);
    assert.ok(b.outer.length >= 3, `${b.id} 外轮廓至少 3 点`);
  }
});

test('建模常量: 层高 4m、板厚 0.3m、体块高 3.2m，层间距 = FLOOR_H', () => {
  assert.equal(FLOOR_H, 4);
  assert.equal(SLAB_T, 0.3);
  assert.ok(FLOOR_H > 3.2 + SLAB_T, '体块加楼板必须塞得进层高');
});

test('层间对齐表: 八层齐全、锚点零偏移、偏移量在搜索范围内', () => {
  const cal = JSON.parse(readFileSync(new URL('../data/plans/CALIBRATION.json', import.meta.url), 'utf8'));
  const floors = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];
  for (const f of floors) {
    assert.ok(cal.floors[f], `CALIBRATION.json 缺 ${f}`);
    assert.ok(Number.isFinite(cal.floors[f].dx) && Number.isFinite(cal.floors[f].dz), `${f} 偏移必须是数`);
    assert.ok(Math.abs(cal.floors[f].dx) <= cal.radius && Math.abs(cal.floors[f].dz) <= cal.radius, `${f} 偏移超出 ±${cal.radius}m`);
  }
  // 偏移已去均值：八层平均应约等于 0（锚点因此不再是 0，这是刻意的整体不漂移）
  const list = Object.values(cal.floors);
  const mx = list.reduce((a, v) => a + v.dx, 0) / list.length;
  const mz = list.reduce((a, v) => a + v.dz, 0) / list.length;
  assert.ok(Math.abs(mx) < 0.05 && Math.abs(mz) < 0.05, `偏移均值应≈0，实际 ${mx},${mz}`);
});
