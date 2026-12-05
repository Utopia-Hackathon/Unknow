// 新页导览纯函数单测（#147 路 B，C）
// 关键：用真实 f8 数据复现 A 在 #147 的实测读数（直接 6/42、吸附后 41/42），
// 证明「plan 坐标自足」这条路的卡点只是吸附，不是数据缺失。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  doorToWorld, snapToWalkable, matchStoreToBlock, doorTargetOf,
  filterRouteNodes, buildSameFloorRoute, buildCrossFloorRoute, corridorAnchor,
} from './planNavigation.js';
import { buildPlanFloors, isWalkable, floorBaseY } from './planScene.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const CAL = read('../data/plans/CALIBRATION.json').floors;

function realModel() {
  const plans = [];
  for (let i = 1; i <= 8; i += 1) {
    const floor = `f${i}`;
    plans.push({ floor, plan: read(`../data/plans/${floor}/plan.json`) });
  }
  return buildPlanFloors(plans, { align: CAL });
}

test('门口点变换: wx=px+dx, wz=-py-dz；f8 例 [-26.63,-16.88] → [-26.30,16.50]', () => {
  assert.deepEqual(doorToWorld([-26.63, -16.88], CAL.f8), [-26.3, 16.5]);
  assert.deepEqual(doorToWorld([1, 2], { dx: 0, dz: 0 }), [1, -2]);
  assert.equal(doorToWorld(null, CAL.f8), null);
  assert.equal(doorToWorld([NaN, 2], CAL.f8), null);
});

test('真实数据: f8 门口点直接变换 6/42 可站，环形吸附后 41/42（复现 A 的实测）', () => {
  const model = realModel();
  const plan = read('../data/plans/f8/plan.json');
  const doors = plan.corridors.doors;
  let direct = 0;
  let snapped = 0;
  const distances = [];
  for (const d of doors) {
    const [x, z] = doorToWorld(d.door, CAL.f8);
    if (isWalkable(model, 'f8', x, z, 0.35)) direct += 1;
    const s = snapToWalkable(model, 'f8', x, z);
    if (s.ok) { snapped += 1; distances.push(s.distance); }
  }
  assert.equal(doors.length, 42);
  assert.equal(direct, 6, `直接变换应 6/42 可站，实测 ${direct}`);
  assert.equal(snapped, 41, `吸附后应 41/42 可站，实测 ${snapped}`);
  const median = distances.sort((a, b) => a - b)[Math.floor(distances.length / 2)];
  assert.ok(median <= 0.35, `中位吸附距离应 ≤0.35m，实测 ${median}`);
  assert.ok(Math.max(...distances) <= 1.5, '最大吸附距离 ≤1.5m');
});

test('吸附失败: 楼板外深处不硬落，返回 ok:false / distance:null', () => {
  const model = realModel();
  const s = snapToWalkable(model, 'f8', 500, 500);
  assert.equal(s.ok, false);
  assert.equal(s.distance, null);
});

test('店名匹配: f8 精确/包含命中，歧义标 ambiguous，f1 零命名返回 null', () => {
  const f8 = read('../data/plans/f8/names.json').blocks;
  const exact = matchStoreToBlock({ name: '太二酸菜鱼' }, f8);
  assert.equal(exact.id, 'b011');
  assert.equal(exact.score, 3);
  const contained = matchStoreToBlock({ name: '曼玉融合餐厅' }, f8);
  assert.equal(contained.id, 'b004');
  // 歧义判定用合成 fixture：原先拿真实数据里 b012/b032 同名做用例，
  // 但 b032 那个「果雨吧」是早期按两中庭锚点推测的、用户 12-02 标注已把果雨吧定在 b012，
  // 数据修掉后不能用真实数据再触发歧义，否则用例会把数据 bug 固化成预期。
  const dup = {
    a1: { name: '果雨吧', kind: 'shop' },
    a2: { name: '果雨吧', kind: 'shop' },
  };
  const multi = matchStoreToBlock({ name: '果雨吧' }, dup);
  assert.equal(multi.ambiguous, true, '两块同名必须标歧义');
  assert.equal(matchStoreToBlock({ name: '不存在的店' }, f8), null);
  const f1 = read('../data/plans/f1/names.json').blocks;
  assert.equal(matchStoreToBlock({ name: '太二酸菜鱼' }, f1), null, 'f1 0 命名不能硬配');
});

test('门口终点: 有门可站返回 ok，缺门/站不下返回 ok:false 不编坐标', () => {
  const model = realModel();
  const f8 = read('../data/plans/f8/plan.json');
  const names = read('../data/plans/f8/names.json').blocks;
  const t = doorTargetOf(model, 'f8', f8, CAL.f8, 'b011', names);
  assert.equal(t.ok, true);
  assert.equal(t.floor, 'f8');
  assert.equal(t.blockName, '太二酸菜鱼');
  assert.equal(isWalkable(model, 'f8', t.x, t.z, 0.35), true);
  const missing = doorTargetOf(model, 'f8', f8, CAL.f8, 'not-a-block', names);
  assert.equal(missing.ok, false);
});

test('路径过滤: 走廊节点过 isWalkable，店铺中心的点被吸附或丢弃', () => {
  const model = realModel();
  const nodes = filterRouteNodes(model, 'f8', [
    { x: 500, z: 500 },   // 楼板外：吸附不到 → 丢弃
    { x: 0, z: 0 },       // 中庭：由吸附处理
  ]);
  for (const p of nodes) assert.equal(isWalkable(model, 'f8', p.x, p.z, 0.35), true, '每个节点必须可站');
  assert.equal(nodes.some((p) => p.x === 500), false, '楼板外节点不得硬落');
});

test('同层/跨层折线: 节点 floor 正确、层间 y 连续不跳变', () => {
  const model = realModel();
  const same = buildSameFloorRoute(model, 'f8', { x: 0, z: 0 }, { x: 2, z: 2 });
  assert.ok(same.every((p) => p.floor === 'f8'));

  const anchors = {
    f6: { x: 0, z: 0, note: 'a' },
    f7: { x: 1, z: 1, note: 'b' },
    f8: { x: 2, z: 2, note: 'c' },
  };
  const cross = buildCrossFloorRoute(model, anchors, 'f6', 'f8');
  assert.deepEqual(cross.map((p) => p.floor), ['f6', 'f7', 'f8']);
  assert.deepEqual(cross.map((p) => p.y), [floorBaseY(5) + 0.08, floorBaseY(6) + 0.08, floorBaseY(7) + 0.08]);
  for (let i = 1; i < cross.length; i += 1) {
    assert.ok(cross[i].y > cross[i - 1].y, '层间必须连续上升');
    assert.equal(Math.abs(cross[i].y - cross[i - 1].y), 4, '相邻层落差 4m');
  }
});

test('走廊锚点: 从真实 polygons 取到可走点，带来源标注', () => {
  const model = realModel();
  const plan = read('../data/plans/f8/plan.json');
  const a = corridorAnchor(model, 'f8', plan, CAL.f8, { prefer: 'center' });
  assert.ok(a, 'f8 主走廊应能取到锚点');
  assert.equal(isWalkable(model, 'f8', a.x, a.z, 0.35), true);
  assert.match(a.source, /corridors\.polys/);
});

test('回归: doorTargetOf 带出 blockCenter，缺质心时为 null（供退后站定定朝向）', () => {
  const model = realModel();
  const f8 = read('../data/plans/f8/plan.json');
  const names = read('../data/plans/f8/names.json').blocks;
  const t = doorTargetOf(model, 'f8', f8, CAL.f8, 'b011', names);
  assert.equal(t.ok, true);
  assert.ok(Array.isArray(t.blockCenter), 'b011 有 centroid，应带出 blockCenter');
  assert.equal(t.blockCenter.length, 2);
  // 质心应与 plan 的 centroid 变换一致
  const b = f8.blocks.find((x) => x.id === 'b011');
  assert.deepEqual(t.blockCenter, doorToWorld(b.centroid, CAL.f8));
});
