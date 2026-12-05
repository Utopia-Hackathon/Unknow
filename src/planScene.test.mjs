// 新建模场景的纯函数不变量（C 侧自测，2026-12-02）。
// 在 Node 中检验尺寸、坐标、可行走性与场景树；渲染观感由浏览器复核。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3 } from 'three';
import {
  FLOOR_H, SLAB_T, SHOP_H, WALL_T, EYE_H, floorBaseY, planToWorld,
  buildPlanFloors, convexHull, pointInPolygon, isWalkable, startPointOf, smoothPolygon, setPlanLayout,
  firstPersonPoseOf,
} from './planScene.js';

test('尺寸契约: 店铺顶面 = 上一层楼板底面（不留缝不重叠）', () => {
  assert.equal(FLOOR_H, 4);
  assert.equal(SLAB_T, 0.3);
  assert.ok(Math.abs(SLAB_T + SHOP_H - FLOOR_H) < 1e-9, `SLAB_T(${SLAB_T}) + SHOP_H(${SHOP_H}) 必须等于 FLOOR_H(${FLOOR_H})`);
  assert.ok(EYE_H > 1.5 && EYE_H < 1.8, '人眼高度应在 1.5–1.8m');
  assert.equal(floorBaseY(0), 0);
  assert.equal(floorBaseY(3), 12);
});

test('坐标: plan(x,y) → 世界(x,-y)，与挤出后的几何一致', () => {
  assert.deepEqual(planToWorld([3, 5]), [3, -5]);
  assert.deepEqual(planToWorld([-2, 0]), [-2, -0]);
});

test('凸包: 凹点被剔除，边界点全部在包内或包上', () => {
  const hull = convexHull([[-2, -2], [2, -2], [2, 2], [-2, 2], [0, 0], [1, 0.4]]);
  assert.equal(hull.length, 4);
  for (const [x, z] of hull) assert.ok(Math.abs(x) === 2 && Math.abs(z) === 2);
});

// 造一个 12×12m 的合成楼层：外墙内 1 个 4×4m 店铺
function syntheticModel() {
  const hull = [[-6, -6], [6, -6], [6, 6], [-6, 6]];
  const shop = [[-2, -2], [2, -2], [2, 2], [-2, 2]];
  const bbox = (poly) => {
    const xs = poly.map((q) => q[0]);
    const zs = poly.map((q) => q[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  return {
    floors: [{
      id: 'f1', index: 0, y: 0, hull,
      units: [{ poly: shop, bbox: bbox(shop) }],
    }],
  };
}

test('可行走: 走廊可站、店铺里不可站、墙边留安全距', () => {
  const m = syntheticModel();
  assert.equal(isWalkable(m, 'f1', 4, 4, 0.4), true, '空场可站');
  assert.equal(isWalkable(m, 'f1', 0, 0, 0.4), false, '店铺里不可站');
  assert.equal(isWalkable(m, 'f1', 2.2, 0, 0.4), false, '贴店铺边界 0.2m 不可站（margin 0.4）');
  assert.equal(isWalkable(m, 'f1', 2.6, 0, 0.4), true, '离店铺 0.6m 可站');
  assert.equal(isWalkable(m, 'f1', 5.9, 0, 0.4), false, '贴外墙不可站');
  assert.equal(isWalkable(m, 'f1', 20, 0, 0.4), false, '楼板外不可站');
});

test('起步点: 质心落在店铺里时，能退到可走点', () => {
  const m = syntheticModel();
  const [x, z] = startPointOf(m, 'f1');
  assert.equal(isWalkable(m, 'f1', x, z, 0.5), true, `起步点 (${x},${z}) 必须可站`);
  assert.ok(Math.hypot(x, z) > 2, '应避开正中的店铺');
});

test('第一人称起步: 可站，并面向本层主中庭而不是实体墙', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const { floors: align } = read('../data/plans/CALIBRATION.json');
  const plans = ['f7', 'f8'].map((floor) => ({ floor, plan: read(`../data/plans/${floor}/plan.json`) }));
  const model = buildPlanFloors(plans, { align });
  const pose = firstPersonPoseOf(model, 'f8');
  assert.ok(pose);
  assert.equal(isWalkable(model, 'f8', pose.x, pose.z, 0.42), true);
  assert.match(pose.source, /start:w001|atrium-rim:w001/);
  const f = model.floors.find(({ id }) => id === 'f8');
  const atrium = f.atriums.find(({ id }) => id === 'w001');
  const center = atrium.poly.reduce((sum, [x, z]) => ({
    x: sum.x + x / atrium.poly.length,
    z: sum.z + z / atrium.poly.length,
  }), { x: 0, z: 0 });
  assert.ok((pose.lookAt.x - pose.x) * (center.x - pose.x) +
    (pose.lookAt.z - pose.z) * (center.z - pose.z) > 0);
  assert.ok(Math.hypot(pose.lookAt.x - pose.x, pose.lookAt.z - pose.z) > 2);
});

test('分层可见性: 展示某层时只显示该层，第一人称才开天花板', () => {
  const mk = (id, y) => ({ id, index: y, y, group: { visible: false }, ceiling: { visible: false }, units: [], hull: [] });
  const model = { floors: [mk('f1', 0), mk('f2', 4), mk('f3', 8)] };

  setPlanLayout(model, 'f2', { firstPerson: false });
  assert.deepEqual(model.floors.map((f) => f.group.visible), [false, true, false], '第三人称只显示当前层');
  assert.deepEqual(model.floors.map((f) => f.ceiling.visible), [false, false, false], '第三人称不开天花板');

  setPlanLayout(model, 'f2', { firstPerson: true });
  assert.equal(model.floors[1].ceiling.visible, true, '第一人称开天花板');
  assert.equal(model.floors[2].group.visible, false, '高于该层的仍然隐藏');

  setPlanLayout(model, null, { all: true });
  assert.deepEqual(model.floors.map((f) => f.group.visible), [true, true, true], '全部视图显示所有层');
  assert.deepEqual(model.floors.map((f) => f.ceiling.visible), [false, false, false], '全部视图不开天花板');
});

test('精修幕墙随裁层收起，塔楼挂件遵守取景高度', () => {
  const block = { id: 's1', kind: 'unit', outer: [[-12, -12], [12, -12], [12, 12], [-12, 12]] };
  const model = buildPlanFloors(['f1', 'f2', 'f3'].map((floor) => ({ floor, plan: { blocks: [block] } })));
  const facade = model.shell.children.find((mesh) => mesh.userData.kind === 'plan-facade-podium');
  const mullions = model.massing.children.find((mesh) => mesh.userData.kind === 'plan-facade-tower-mullion');
  assert.ok(facade.children.some((mesh) => mesh.userData.kind === 'plan-facade-low-glass' && mesh.count > 0));
  assert.ok(mullions.isInstancedMesh && mullions.count > 0);
  assert.ok(new Box3().setFromObject(model.massing).max.y <= model.bounds.towerTopY + 1e-6);
  setPlanLayout(model, 'f2', { firstPerson: true });
  assert.equal(facade.visible, false);
  assert.equal(model.massing.visible, false);
  setPlanLayout(model, null, { all: true });
  assert.equal(facade.visible, true);
  assert.equal(model.massing.visible, true);
});

test('屋顶边缘与不对称裙房轮廓重合，不沿 Z 轴镜像', () => {
  const block = { id: 's1', kind: 'unit', outer: [[-12, -4], [12, -4], [12, 16], [-12, 16]] };
  const model = buildPlanFloors([{ floor: 'f1', plan: { blocks: [block] } }]);
  const roof = model.shell.children.find((mesh) => mesh.userData.kind === 'plan-roof');
  const position = roof.geometry.attributes.position;
  for (const [x, z] of model.hull) {
    let found = false;
    for (let i = 0; i < position.count; i++) {
      if (Math.hypot(position.getX(i) - x, position.getZ(i) - z) < 1e-5) found = true;
    }
    assert.ok(found, `屋顶缺少轮廓顶点 (${x}, ${z})`);
  }
});

test('跨两层扶梯在中间层也显示，逐层扶梯不显示在无关楼层', () => {
  const block = { id: 's1', kind: 'unit', outer: [[-12, -12], [12, -12], [12, 12], [-12, 12]] };
  const model = buildPlanFloors(['f4', 'f5', 'f6', 'f7', 'f8'].map((floor) => ({ floor, plan: { blocks: [block] } })));
  const flying = { userData: { floors: ['f6', 'f8'] }, visible: false };
  const regular = { userData: { floors: ['f4', 'f5'] }, visible: false };
  model.escalatorMeshes = [flying, regular];
  setPlanLayout(model, 'f7', { firstPerson: true });
  assert.equal(flying.visible, true);
  assert.equal(regular.visible, false);
  setPlanLayout(model, 'f5');
  assert.equal(flying.visible, false);
  assert.equal(regular.visible, true);
  setPlanLayout(model, null, { all: true });
  assert.equal(flying.visible, true);
  assert.equal(regular.visible, true);
});

test('8F 样板定位到 w001 和已命名铺位，走廊与洞口判定不变', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const plan = read('../data/plans/f8/plan.json');
  const { floors: align } = read('../data/plans/CALIBRATION.json');
  const plans = ['f7', 'f8'].map((floor) => ({ floor, plan }));
  const model = buildPlanFloors(plans, { align });
  const floor = model.floors[1];
  const sample = floor.group.children.find((child) => child.userData.kind === 'plan-f8-sample');
  assert.equal(sample.userData.atrium, 'w001');
  for (const id of ['b011', 'b003', 'b004', 'b010']) assert.ok(sample.userData.frontages.includes(id));
  assert.ok(sample.userData.frontages.length >= 15,
    `已命名 8F 店铺应批量生成文字门面，实际 ${sample.userData.frontages.length}`);
  assert.ok(sample.children.some((mesh) => mesh.userData.kind === 'plan-f8-railing-glass' && mesh.count > 0));
  assert.ok(floor.overhead.children.some((mesh) => mesh.userData.kind === 'plan-f8-light-strip' && mesh.count > 0));
  assert.equal(isWalkable(model, 'f8', 8, 6, 0.4), true);
  assert.equal(isWalkable(model, 'f8', 8, 14, 0.4), false);

  setPlanLayout(model, 'f8');
  assert.equal(floor.group.visible, true);
  assert.equal(floor.overhead.visible, false);
  setPlanLayout(model, 'f8', { firstPerson: true });
  assert.equal(floor.overhead.visible, true);
  setPlanLayout(model, 'f7', { firstPerson: true });
  assert.equal(floor.group.visible, false);
  assert.equal(floor.overhead.visible, false);
});

test('点包含: 边界判定与多边形一致（凸包用）', () => {
  const poly = [[0, 0], [4, 0], [4, 4], [0, 4]];
  assert.equal(pointInPolygon(2, 2, poly), true);
  assert.equal(pointInPolygon(-1, 2, poly), false);
  assert.ok(WALL_T > 0);
});

test('平滑: Chaikin 每轮顶点翻倍，且不越出原多边形包围盒', () => {
  const poly = [[0, 0], [10, 0], [10, 6], [0, 6]];
  const sm = smoothPolygon(poly, 2);
  assert.equal(sm.length, poly.length * 4, '每次迭代顶点翻倍');
  const xs = sm.map((p) => p[0]);
  const zs = sm.map((p) => p[1]);
  assert.ok(Math.min(...xs) >= -1e-9 && Math.max(...xs) <= 10 + 1e-9, 'x 不越界');
  assert.ok(Math.min(...zs) >= -1e-9 && Math.max(...zs) <= 6 + 1e-9, 'z 不越界');
});

test('地板/开洞: 大 void 开洞、小 void 当走廊（阈值 60㎡）', async () => {
  const { VOID_HOLE_MIN } = await import('./planScene.js');
  assert.equal(VOID_HOLE_MIN, 60);
  assert.ok(VOID_HOLE_MIN > 10 && VOID_HOLE_MIN < 200, '阈值应在经验区间');
});
