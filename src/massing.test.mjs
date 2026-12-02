// 塔楼体量（#102 P3 / #118 第 2 项）的纯数据不变量。
// 只锁「比例换算正确、不越出裙房包围盒、塔高高于裙房」，不锁具体造型。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOWERS, PODIUM_HEIGHT, towerFootprints, massingTopY } from './massing.js';

const BOUNDS = { minX: -30, maxX: 30, minZ: -40, maxZ: 40, w: 60, d: 80 };

test('体量换算: 归一化比例落到裙房包围盒内且矩形有效', () => {
  const towers = towerFootprints(BOUNDS);
  assert.equal(towers.length, TOWERS.length);
  for (const t of towers) {
    assert.ok(t.x0 < t.x1, `${t.id} x 矩形无效`);
    assert.ok(t.z0 < t.z1, `${t.id} z 矩形无效`);
    assert.ok(t.x0 >= BOUNDS.minX - 1e-9 && t.x1 <= BOUNDS.maxX + 1e-9, `${t.id} 越出裙房 x 范围`);
    assert.ok(t.z0 >= BOUNDS.minZ - 1e-9 && t.z1 <= BOUNDS.maxZ + 1e-9, `${t.id} 越出裙房 z 范围`);
    assert.ok(t.height > PODIUM_HEIGHT, `${t.id} 塔高必须高于裙房，否则不是塔楼`);
  }
});

test('体量换算: u/v 反写（u0>u1）也能得到同一矩形', () => {
  const flip = [{ id: 't', label: 't', u0: 0.6, v0: 0.6, u1: 0.2, v1: 0.2, height: 100, tone: 'glass' }];
  const [t] = towerFootprints(BOUNDS, flip);
  assert.ok(t.x0 < t.x1 && t.z0 < t.z1);
  assert.ok(Math.abs(t.x1 - (BOUNDS.minX + BOUNDS.w * 0.6)) < 1e-9);
});

test('体量换算: 两栋塔不重叠（远看是两栋，不是一坨）', () => {
  const [a, b] = towerFootprints(BOUNDS);
  const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const overlapZ = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  assert.ok(overlapX <= 0 || overlapZ <= 0, '主塔与次塔的投影不应重叠');
});

test('取景高度: massingTopY 取塔顶；无塔时退回裙房高度', () => {
  assert.equal(massingTopY(BOUNDS), Math.max(...TOWERS.map((t) => t.height)));
  assert.equal(massingTopY(BOUNDS, 40), Math.max(40, massingTopY(BOUNDS)));
  assert.equal(massingTopY(BOUNDS, 40, []), 40);
});
