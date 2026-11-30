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

test('planStats + 数据不变量: f1 有 87 地块与 43 内部空场，坐标已换算成米', () => {
  const s = planStats([{ floor: 'f1', plan }]);
  assert.equal(s.f1.unit, 87);
  assert.equal(s.f1.void, 43);
  assert.equal(s.f1.scale, 12);
  assert.equal(s.f1.outside, 1, '画外白区只该有 1 块');
  // 坐标在 viewBox 内（换算没被做过两次）
  for (const b of plan.blocks) {
    for (const [x, y] of b.outer) {
      assert.ok(x >= -0.5 && x <= plan.viewBox.w + 0.5, `${b.id} x=${x} 越界`);
      assert.ok(y >= -0.5 && y <= plan.viewBox.h + 0.5, `${b.id} y=${y} 越界`);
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
