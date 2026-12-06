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
import { Vector3, PerspectiveCamera } from 'three';
import { canWalkSegment } from './planWalking.js';
import { createPlanTransport, rideSequence } from './planTransport.js';
import { createPlanGuide } from './planGuide.js';
import { addPlanEscalators } from './planEscalators.js';
import { addPlanEntrance } from './planEntrance.js';
import { addPlanLifts } from './planLifts.js';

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
  const plan = { blocks: [{ id: 'b005', kind: 'unit' }, { id: 'w002', kind: 'void' }] };
  const later = { b005: { name: '样例店', unitNo: 'L105', kind: 'unknown' },
    w002: { name: '门厅', kind: 'unknown' } };
  assert.equal(matchStoreToBlock({ name: '样例店', unitNo: 'L105' }, later, plan).id, 'b005');
  assert.equal(matchStoreToBlock({ name: '门厅' }, later, plan), null);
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
  const plan = read('../data/plans/f8/plan.json');
  const start = corridorAnchor(model, 'f8', plan, CAL.f8);
  const target = doorTargetOf(model, 'f8', plan, CAL.f8, 'b011');
  const same = buildSameFloorRoute(model, 'f8', start, target);
  assert.ok(same.length >= 2);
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

const rectangle = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const testFloor = (id, y, holesPoly = [], units = []) => ({
  id, y, hull: rectangle(0, 0, 12, 12), holesPoly, units,
});

test('同层整段避开体块及中庭，并拒绝无路的落点', () => {
  const unit = { poly: rectangle(4, 2, 6, 8), bbox: { x0: 4, z0: 2, x1: 6, z1: 8 } };
  const floor = testFloor('f1', 0, [rectangle(7, 4, 8, 8)], [unit]);
  const model = { floors: [floor] };
  const from = { x: 2, z: 5 };
  const to = { x: 10, z: 5 };
  assert.equal(isWalkable(model, 'f1', from.x, from.z), true);
  assert.equal(isWalkable(model, 'f1', to.x, to.z), true);
  assert.equal(canWalkSegment(model, 'f1', from, to), false);
  assert.equal(canWalkSegment(model, 'f1', { x: 6.5, z: 5 }, to), false);
  const route = buildSameFloorRoute(model, 'f1', from, to);
  assert.ok(route.length > 2);
  assert.deepEqual(route.at(-1), { ...to, floor: 'f1' });
  assert.ok(route.slice(1).every((point, i) => canWalkSegment(model, 'f1', route[i], point)));
  assert.deepEqual(buildSameFloorRoute(model, 'f1', from, { x: 5, z: 5 }), []);
});

function liftFixture() {
  const model = { floors: [testFloor('f1', 0), testFloor('f2', 4, [rectangle(4, 3, 7, 8)])],
    transportDevices: new Set(['lift', 'belt']) };
  const verified = (floor, x, z) => ({ status: 'verified', evidence: 'test fixture', floor, point: [x, -z] });
  const entrance = { ...verified('f1', 2, 2), id: 'east' };
  const door = { ...verified('f2', 10, 7), blockId: 'shop' };
  const transfer = {
    ...verified('f1', 2, 5.5), id: 'lift', kind: 'lift',
    from: verified('f1', 2, 5.5), to: verified('f2', 8.5, 5.5),
    track: [[5.5, 0.3, 5.5], [5.5, 4.3, 5.5]],
  };
  const data = { version: 1, defaultEntrance: 'east', entrances: [entrance], doors: [door], transfers: [transfer] };
  return { model, data, transfer };
}

test('跨层路线只用确认并建入场景的设备，缺开口即断开', () => {
  const { model, data, transfer } = liftFixture();
  const network = createPlanTransport(model, {}, data);
  const target = network.doors.get('f2:shop');
  const route = network.route(network.entrance, target);
  assert.deepEqual(route.map(({ kind }) => kind), ['walk', 'lift', 'walk']);
  assert.deepEqual(rideSequence(route).map(({ stage }) => stage),
    ['walk', 'call', 'open', 'board', 'close', 'ride', 'open', 'exit', 'walk']);
  assert.deepEqual(network.route(target, network.entrance), []);
  assert.deepEqual(network.route(network.entrance, target, 'escalator'), []);
  const belt = { ...transfer, id: 'belt', kind: 'escalator', track: [[5.5, 0.3, 5.5], [6.6, 4.3, 5.5]] };
  const both = createPlanTransport(model, {}, { ...data, transfers: [transfer, belt] });
  assert.deepEqual(both.route(both.entrance, target, 'escalator').map(({ kind }) => kind), ['walk', 'escalator', 'walk']);
  assert.equal(createPlanTransport(model, {}, { ...data, transfers: [{ ...transfer, status: 'candidate' }] }).transfers.length, 0);
  assert.equal(createPlanTransport({ ...model, transportDevices: new Set() }, {}, data).transfers.length, 0);
  assert.equal(createPlanTransport({ ...model, floors: [model.floors[0], testFloor('f2', 4)] }, {}, data)
    .transfers.length, 0);
});

test('自动与手动使用同一乘梯阶段，取消后在到站平台交还', () => {
  const { model, data } = liftFixture();
  const camera = new PerspectiveCamera();
  const floors = [];
  const messages = [];
  const store = { name: '测试商铺', floor: 'f2' };
  let manualStarts = 0;
  const guide = createPlanGuide({
    camera, model, navigation: data, align: {},
    controls: { target: new Vector3() },
    plans: [{ floor: 'f2', plan: { blocks: [{ id: 'shop', centroid: [10.5, -7] }] } }],
    namesByFloor: { f2: { blocks: { shop: { name: store.name, kind: 'shop' } } } },
    onFloorChange: (id) => { floors.push(id); guide.setVisibleFloor(id); },
    onManualStart: () => manualStarts++,
    onMessage: (message) => messages.push(message),
  });
  const run = (until = () => false) => {
    for (let i = 0; i < 600 && guide.isAnimating() && !until(); i++) {
      const before = camera.position.clone();
      guide.update(0.05);
      assert.ok(camera.position.distanceTo(before) <= 0.101);
    }
  };
  assert.equal(guide.fromEntrance(store).ok, true);
  run();
  assert.equal(guide.isAnimating(), false);
  assert.ok(messages.at(-1).includes('已到达'));
  assert.equal(camera.position.x, 10);
  assert.deepEqual(floors, ['f1', 'all', 'f2']);
  assert.equal(guide.fromEntrance(store, { manual: true }).ok, true);
  assert.equal(guide.boardNearby('f1', { x: 2, z: 2 }), false);
  camera.position.set(2, 1.95, 5.5);
  assert.equal(guide.boardNearby('f1', { x: 2, z: 5.5 }), true);
  run(() => messages.at(-1) === '乘梯中');
  assert.equal(guide.cancel(), 'landing');
  run();
  assert.equal(guide.isAnimating(), false);
  assert.equal(camera.position.x, 8.5);
  assert.equal(floors.at(-1), 'f2');
  assert.equal(messages.at(-1), '已到安全平台，可继续手动漫游');
  assert.equal(manualStarts, 3);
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

test('手动同层路线绕开障碍，无可走路径时拒绝启动', () => {
  const shop = { name: '测试店', floor: 'f1' };
  const plan = { blocks: [{ id: 'b001', kind: 'unit' }], corridors: { polys: [[[2, -5]]] } };
  const names = { blocks: { b001: { name: shop.name, kind: 'shop' } } };
  const navigation = { version: 1, doors: [{ blockId: 'b001', floor: 'f1', point: [10, -5],
    status: 'verified', evidence: 'fixture' }] };
  const makeGuide = (obstacle) => {
    const model = { floors: [testFloor('f1', 0, [], [obstacle])] };
    const camera = new PerspectiveCamera();
    let drawn = [];
    const guide = createPlanGuide({ camera, controls: { target: new Vector3() }, model,
      plans: [{ floor: 'f1', plan }], namesByFloor: { f1: names }, navigation });
    guide.setPathFactory((points) => { drawn = points; }, () => {});
    return { guide, model, getDrawn: () => drawn };
  };
  const obstacle = { poly: rectangle(4, 2, 6, 8), bbox: { x0: 4, z0: 2, x1: 6, z1: 8 } };
  const open = makeGuide(obstacle);
  const result = open.guide.startManualTour(shop);
  assert.equal(result.ok, true, result.reason);
  assert.equal(canWalkSegment(open.model, 'f1', result.origin, result.target), false);
  const points = open.getDrawn();
  assert.ok(points.length > 2, '路线必须绕过障碍，而不是直接连线');
  assert.ok(points.slice(1).every((point, index) => canWalkSegment(open.model, 'f1', points[index], point)));
  assert.equal(open.guide.manualRouteTrace()[0].kind, 'walk');

  const wall = { poly: rectangle(4, -1, 6, 13), bbox: { x0: 4, z0: -1, x1: 6, z1: 13 } };
  const blocked = makeGuide(wall);
  const failure = blocked.guide.startManualTour(shop);
  assert.equal(failure.ok, false);
  assert.match(failure.reason, /缺少连续可走通道/);
  assert.equal(blocked.guide.manualTourStatus().active, false);
});

test('手动跨层路线: F1 模型入口逐段 E 到 F8 店门，总览不移动用户机位', () => {
  const plans = [];
  const namesByFloor = {};
  for (let i = 1; i <= 8; i += 1) {
    const floor = `f${i}`;
    const plan = read(`../data/plans/${floor}/plan.json`);
    const names = read(`../data/plans/${floor}/names.json`);
    namesByFloor[floor] = names;
    plans.push({ floor, plan, names: names.blocks });
  }
  const navigation = read('../data/plans/NAVIGATION.json');
  const model = buildPlanFloors(plans, { align: CAL });
  addPlanEscalators(model, CAL, navigation.escalatorFits || []);
  assert.ok(addPlanEntrance(model, navigation.entranceFits));
  assert.ok(addPlanLifts(model, CAL, navigation.liftFits));
  const camera = new PerspectiveCamera();
  const messages = [];
  let guide;
  guide = createPlanGuide({
    camera,
    controls: { target: new Vector3() },
    model,
    plans,
    align: CAL,
    namesByFloor,
    navigation,
    onFloorChange: (floor) => guide.setVisibleFloor(floor),
    onMessage: (message) => messages.push(message),
  });

  const store = { name: '太二酸菜鱼', floor: 'f8' };
  const started = guide.startManualTour(store);
  assert.equal(started.ok, true, started.reason);
  assert.equal(started.startFloor, 'f1');
  assert.equal(started.targetFloor, 'f8');
  assert.deepEqual(started.origin, model.demoEntrance.outside);
  assert.ok(started.steps >= 5, `跨层至少覆盖 1→8 的模型设备，实测 ${started.steps}`);

  const runRide = () => {
    for (let i = 0; i < 1200 && guide.isAnimating(); i += 1) guide.update(0.05);
    assert.equal(guide.isAnimating(), false, '每段乘梯必须在有限阶段内到站');
  };

  let previousFloor = 1;
  while (guide.manualTourStatus().nextFrom) {
    const status = guide.manualTourStatus();
    const nextFloor = Number(status.nextFloor.slice(1));
    assert.ok(nextFloor > previousFloor, `${status.nextFloor} 必须高于上一落点 ${previousFloor}F`);
    camera.position.set(status.nextFrom.x, status.nextFrom.y, status.nextFrom.z);
    assert.equal(
      guide.boardNearby(status.nextFrom.floor, { x: status.nextFrom.x, z: status.nextFrom.z }),
      true,
      `应能在 ${status.nextFrom.floor} 梯口按 E`,
    );
    runRide();
    previousFloor = Number(guide.manualTourStatus().currentFloor.slice(1));
  }

  const beforeFinish = guide.manualTourStatus();
  assert.equal(beforeFinish.currentFloor, 'f8');
  assert.equal(beforeFinish.completedTransfers, beforeFinish.steps);
  camera.position.x = beforeFinish.target.x;
  camera.position.z = beforeFinish.target.z;
  guide.update(0.05, { onFoot: false });
  assert.equal(guide.manualTourStatus().active, true);
  guide.update(0.05);
  assert.equal(guide.manualTourStatus().active, false);
  assert.equal(guide.manualTourStatus().completedTransfers, started.steps);
  assert.ok(guide.manualRouteTrace().length > started.steps, '到达后总览仍可查看整条路线');
  assert.match(messages.at(-1), /已到达 太二酸菜鱼 模型门面/);

  const shops = Object.entries(namesByFloor.f8.blocks).filter(([, entry]) => entry.kind === 'shop' && entry.name);
  assert.equal(shops.length, 20);
  for (const [blockId, { name }] of shops) {
    const result = guide.startManualTour({ blockId, name, floor: 'f8' });
    assert.equal(result.ok, true, `${blockId} ${name}: ${result.reason}`);
  }
});
