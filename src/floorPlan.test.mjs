// 场景模型的结构不变量（C 侧自测，2026-11-30 重整）。
//
// 重整后 floorPlan.js 不再存数据，改成「按层」的几何工具；本文件断言的是
// building.js / floorLayouts.js / data/stores.json 三份数据拼在一起之后的硬约束：
//   A08 第一人称不掉楼板 / 不进中庭；A09/A10 点位落位；A11 不出空白楼层；
//   A13 入口可站、垂直核在楼板上、外壳包得住所有楼板。
// 全部是纯函数（无 DOM / 无 three），可 Node 无头确定性验证。
// 边界：单测证明「数据与几何判定按设计工作」，不替代浏览器里的相机/控制器实走复核。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isOnSlab, inAtriumHole, pointInPolygon, polygonArea, distToPolygonEdge,
  getLayout, pointUnit, matchLayoutShop, slabPatchesFor, rectPolygon, translateTo, expandPolygon,
  registerPoints, cutForCores, fitToSlab, polyInsideFootprint, polyOnSlab,
} from './floorPlan.js';
import {
  LEVELS, SELECTABLE_LEVELS, REGISTRATION, toWorld, ENTRANCES, VERTICAL_CORES, nearestCore,
  MASSING, BOUNDS, FLOOR_LAYOUTS, GROUND_PATCHES, ESCALATOR_RUN,
} from './building.js';

const data = JSON.parse(readFileSync(new URL('../data/stores.json', import.meta.url), 'utf8'));
// #170：stores.json 现在也含「只供搜索、无坐标」的名录条目（x/z=null, coordNote 说明）。
// 几何判据只针对**契约点位**（有坐标的那批），不要把名录条目拉进来判。
const POINTS = data.stores.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z));
registerPoints(POINTS); // 与 main.js 相同：先登记点位补板，再谈「站不站得住」

// —— 数据层：层表与配准 ——
test('A13-楼层按钮: 可导览层只有 6F/7F/8F，场景层共 8 层', () => {
  assert.deepEqual(SELECTABLE_LEVELS.map((l) => l.id), ['f6', 'f7', 'f8']);
  assert.equal(LEVELS.length, 8);
  // y 按 4m 一层递增，6F = 0（与 stores.json / A08–A11 证据同一坐标系）
  assert.equal(LEVELS.find((l) => l.id === 'f6').y, 0);
  assert.equal(LEVELS.find((l) => l.id === 'f8').y, 8);
});

test('配准: 每层判读的中庭中心平移后都落在中庭轴线 (6,-4)', () => {
  for (const L of LEVELS) {
    const a = getLayout(L.id).atrium;
    assert.ok(Math.abs(a.cx - 6) < 1e-9 && Math.abs(a.cz + 4) < 1e-9, `${L.id} 中庭应在 (6,-4)，实际 (${a.cx},${a.cz})`);
    const [cx, cz] = toWorld(L.id, [FLOOR_LAYOUTS[L.id].atrium.cx, FLOOR_LAYOUTS[L.id].atrium.cz]);
    assert.deepEqual([cx, cz], [6, -4]);
  }
});

test('结构: 每层外轮廓闭合、面积 > 0，8 层轮廓互不相同', () => {
  const sigs = new Set();
  for (const L of LEVELS) {
    const lay = getLayout(L.id);
    assert.ok(lay.outline.length >= 4, `${L.id} 外轮廓至少 4 点`);
    assert.ok(Math.abs(polygonArea(lay.outline)) > 200, `${L.id} 轮廓面积应远大于 0`);
    sigs.add(JSON.stringify(lay.outline));
  }
  assert.equal(sigs.size, 8, '每层轮廓都不同——「三层共用一块板」已不存在');
});

test('结构: 停车楼是区域不是铺位；1F 有中央岛台', () => {
  for (const id of ['f3', 'f4']) {
    const lay = getLayout(id);
    assert.ok(lay.zones.some((z) => z.type === 'parking'), `${id} 应有停车区`);
    assert.ok(!lay.shops.some((s) => s.name.includes('停车场')), `${id} 停车场不应出现在铺位里`);
  }
  assert.equal(getLayout('f1').islands.length, 1, '1F 应有中央岛台（正交图确认）');
});

// —— A08：防掉中庭 / 防走出外轮廓 ——
test('A08-isOnSlab: 每层中庭洞内不可站（防掉中庭）', () => {
  for (const L of LEVELS) {
    const a = getLayout(L.id).atrium;
    if (L.id !== 'f1') {
      // 1F 的中庭中心是中央岛台（实心），单独在下面验
      assert.equal(isOnSlab(a.cx, a.cz, L.id), false, `${L.id} 中庭中心不可站`);
    }
    // 取中庭里、岛台外的一点：x 方向偏到椭圆内沿
    assert.equal(isOnSlab(a.cx + a.rx * 0.9, a.cz, L.id), false, `${L.id} 中庭内沿不可站`);
    if (L.id !== 'f1') {
      // 1F 的纵轴内沿落在中央岛台上（实心），是可站的
      assert.equal(isOnSlab(a.cx, a.cz + a.rz * 0.9, L.id), false, `${L.id} 中庭纵轴内沿不可站`);
    }
  }
});

test('A08-isOnSlab: 外轮廓之外不可站（防穿墙）；岛台可站', () => {
  for (const L of LEVELS) {
    assert.equal(isOnSlab(100, 100, L.id), false, `${L.id} 远离建筑不可站`);
    assert.equal(isOnSlab(BOUNDS.maxX + 10, 0, L.id), false, `${L.id} 右外侧不可站`);
  }
  // 1F 岛台在中庭洞里，但它是实心的：Rolex 等四家店就站在这上面
  const island = getLayout('f1').islands[0];
  const [ix, iz] = translateTo(island.polygon, 0, 0).reduce((acc, p) => [acc[0] + p[0] / island.polygon.length, acc[1] + p[1] / island.polygon.length], [0, 0]);
  const cx = island.polygon.reduce((s, p) => s + p[0], 0) / island.polygon.length;
  const cz = island.polygon.reduce((s, p) => s + p[1], 0) / island.polygon.length;
  assert.ok(inAtriumHole(cx, cz, 'f1'), '岛台中心确实在中庭洞里');
  assert.equal(isOnSlab(cx, cz, 'f1'), true, '岛台上可站');
  assert.equal(isOnSlab(ix, iz, 'f1'), true);
});

test('A08-margin: 安全边界把中庭洞等效扩大，不改变轮廓判定', () => {
  const a = getLayout('f8').atrium;
  // 边缘外 0.3m：无 margin 可站，margin=0.6 不可站
  const px = a.cx;
  const pz = a.cz + a.rz + 0.3;
  if (!isOnSlab(px, pz, 'f8', 0.6)) {
    assert.equal(isOnSlab(px, pz, 'f8', 0), true, '边缘外 0.3m 无 margin 可站');
  }
  assert.equal(inAtriumHole(a.cx, a.cz + a.rz + 0.3, 'f8', 0.6), true, 'margin=0.6 时边缘外 0.3m 仍在洞内');
  assert.equal(inAtriumHole(a.cx, a.cz + a.rz + 1.0, 'f8', 0.6), false, '边缘外 1.0m 可站（未过度排除）');
});

// —— A09/A10：契约点位落位 ——
// 2026-12-04：12-04 新增 s11/s12/s13（8F 导览牌铺位号）后点位 10 → 13，
// 快照断言同步；已实测 13 个经 registerPoints 补板后全部 onSlab 且不在中庭洞内。
test('A09-契约点位: 13 个全部站在所在层楼板上，且不在中庭洞里', () => {
  assert.equal(POINTS.length, 13);
  for (const s of POINTS) {
    const lay = getLayout(s.floor);
    assert.ok(lay, `${s.id} 的楼层 ${s.floor} 应存在`);
    assert.equal(inAtriumHole(s.x, s.z, s.floor), false, `${s.id} 不应在中庭洞里`);
    assert.equal(isOnSlab(s.x, s.z, s.floor), true, `${s.id} (${s.x},${s.z}) 应站在 ${s.floor} 楼板上`);
    assert.ok(s.entrance && Number.isFinite(s.entrance.x), `${s.id} 须有 entrance（D007）`);
  }
});

test('A09-补板: 伸出判读轮廓的契约点位都有显式补板承接，补板数不超过点位数', () => {
  let total = 0;
  for (const L of LEVELS) {
    const patches = slabPatchesFor(POINTS, getLayout(L.id));
    for (const p of patches) {
      assert.ok(Math.abs(polygonArea(p.polygon)) > 5, `${p.name} 面积应 > 5㎡`);
      assert.ok(p.storeId, '补板必须写明承接哪个点位');
    }
    total += patches.length;
  }
  assert.ok(total >= 1 && total <= POINTS.length, `补板数应在 1..${POINTS.length}，实际 ${total}`);
});

test('A09-pointUnit: 几何迁就坐标——单元中心 = stores.json 的 x/z，不被布局改写', () => {
  for (const s of POINTS) {
    const u = pointUnit(s, getLayout(s.floor));
    const cx = u.poly.reduce((a, p) => a + p[0], 0) / u.poly.length;
    const cz = u.poly.reduce((a, p) => a + p[1], 0) / u.poly.length;
    assert.ok(Math.abs(cx - s.x) < 1e-9 && Math.abs(cz - s.z) < 1e-9, `${s.id} 单元中心应等于实测坐标`);
    assert.ok(Math.abs(polygonArea(u.poly)) > 4, `${s.id} 单元面积应 > 4㎡`);
    assert.ok(u.facePoint, `${s.id} 应有门脸点`);
  }
});

test('A09-匹配: 点位按店名对上布局里的店，取其面宽进深（CGV 是大块）', () => {
  const s10 = POINTS.find((s) => s.id === 's10');
  const m = matchLayoutShop(s10, getLayout('f6'));
  assert.equal(m.name, 'CGV影城');
  const u = pointUnit(s10, getLayout('f6'));
  assert.ok(u.w * u.d >= 100, `CGV 面宽×进深应 ≥ 100㎡，实际 ${u.w * u.d}`);
  // 炉小哥已关店，布局里没有：取不到就回落到通用尺寸，不编造匹配
  const s04 = POINTS.find((s) => s.id === 's04');
  assert.equal(matchLayoutShop(s04, getLayout('f8')), null);
  assert.equal(pointUnit(s04, getLayout('f8')).w, 5);
});

// —— A11：不出空白楼层 ——
test('A11-背景铺位: 每层都有可画的背景铺位（扣除落在中庭洞里的判读误差后仍 > 0）', () => {
  for (const L of LEVELS) {
    const lay = getLayout(L.id);
    const drawable = lay.shops.filter((s) => {
      const onIsland = lay.islands.some((i) => pointInPolygon(s.x, s.z, i.polygon));
      return !inAtriumHole(s.x, s.z, L.id) || onIsland;
    });
    assert.ok(drawable.length >= 10, `${L.id} 可画背景铺位应 ≥ 10，实际 ${drawable.length}`);
  }
});

// —— A13：入口 / 垂直核 / 外壳 ——
test('A13-入口: 主入口在 1F，门外可站、门内可站、贴在外墙的一条边上', () => {
  const e = ENTRANCES[0];
  assert.equal(e.floor, 'f1');
  assert.equal(isOnSlab(e.inside.x, e.inside.z, 'f1'), true, '门内大堂可站');
  assert.equal(isOnSlab(e.outside.x, e.outside.z, 'f1'), false, '门外在楼板外（门外是广场，不是楼板）');
  let best = Infinity;
  for (const block of MASSING) {
    const n = block.footprint.length;
    for (let i = 0; i < n; i++) {
      best = Math.min(best, distToPolygonEdge(e.x, e.z, block.footprint));
    }
  }
  assert.ok(best < 1.5, `主入口应贴在外墙上（距墙 ${best.toFixed(2)}m）`);
});

test('A13-垂直核: 每个核在它经过的每一层都站在楼板上、不在中庭、不压契约点位', () => {
  assert.ok(VERTICAL_CORES.length >= 4);
  for (const core of VERTICAL_CORES) {
    for (const fid of core.floors) {
      assert.equal(isOnSlab(core.x, core.z, fid), true, `${core.id} 在 ${fid} 应站在楼板上`);
      // 扶梯本来就贴着中庭边：按缩小 1.5m 的洞算，不在洞里即可
      assert.equal(inAtriumHole(core.x, core.z, fid, -1.5), false, `${core.id} 在 ${fid} 不应在中庭洞里`);
      for (const s of POINTS.filter((p) => p.floor === fid)) {
        const u = pointUnit(s, getLayout(fid));
        assert.equal(pointInPolygon(core.x, core.z, u.poly), false, `${core.id} 在 ${fid} 不应压在契约点位 ${s.id} 上`);
      }
    }
  }
  // 导航找得到扶梯：任一层任一点都能取到最近的扶梯核
  for (const L of LEVELS) {
    assert.ok(nearestCore(0, 0, L.id, 'escalator'), `${L.id} 应有扶梯核`);
  }
});

test('核优先-铺位让位: 框住核的背景铺位矩形被切掉朝核的一侧，让不出地方的剔除', () => {
  // 用 8F 的 1 号电梯厅做样本：顶层没有扶梯斜升段，保留区只有核位周围一块
  const core = VERTICAL_CORES.find((c) => c.id === 'lift-1');
  const big = rectPolygon(core.x, core.z, 12, 12); // 正好把电梯厅围在中间的大铺位
  const cut = cutForCores(big, 'f8');
  assert.ok(cut, '大铺位切完应仍有足够面积');
  assert.equal(pointInPolygon(core.x, core.z, cut), false, '切后核不在铺位里');
  // 小到让不出地方的，返回 null（这家店宁可不在该层画）
  assert.equal(cutForCores(rectPolygon(core.x, core.z, 2, 2), 'f8'), null);
  // 不压核的铺位原样返回
  const far = rectPolygon(-20, -14, 3, 3);
  assert.equal(cutForCores(far, 'f8'), far);
});

// —— A13-3：画出来的铺位不得悬在楼板外（穿模）——
test('A13-3-铺位收进楼板: 切核 + 内收/内移之后，所有画出来的背景铺位九点都在楼板外沿之内', () => {
  let drawn = 0;
  let inset = 0;
  let moved = 0;
  let skipped = 0;
  let maxShift = 0;
  for (const L of LEVELS) {
    const lay = getLayout(L.id);
    for (const shop of lay.shops) {
      const onIsland = lay.islands.some((isl) => pointInPolygon(shop.x, shop.z, isl.polygon));
      if (inAtriumHole(shop.x, shop.z, L.id) && !onIsland) continue; // 已在 backdropShops 里跳过
      const cut = cutForCores(shop.poly, L.id);
      if (cut === null) continue; // 让位给垂直核，不画
      const fit = fitToSlab(cut, L.id);
      if (fit === null) {
        skipped += 1;
        continue;
      }
      drawn += 1;
      if (fit.scale < 1) inset += 1;
      if (fit.shift > 0) { moved += 1; maxShift = Math.max(maxShift, fit.shift); }
      assert.ok(fit.scale >= 0.6, `${L.id}/${shop.name} 内收比例 ${fit.scale} 不应低于下限`);
      assert.ok(fit.shift <= 5, `${L.id}/${shop.name} 平移 ${fit.shift}m 超出上限`);
      assert.equal(polyInsideFootprint(fit.poly, L.id), true, `${L.id}/${shop.name} 收完仍不在楼板内`);
    }
  }
  // 这两条断言是「测到真缺陷」的证据：11-30 实测 41 家伸出外沿，其中 17 家店心都在楼板外
  assert.ok(inset > 0, `应有铺位被内收，实际 ${inset}`);
  assert.ok(moved > 0, `应有铺位被内移（判读轮廓偏小），实际 ${moved}`);
  assert.ok(skipped <= 6, `内收 + 内移之后只该剔极少数对不上的店，实际剔了 ${skipped}`);
  assert.ok(drawn > 160, `可画铺位应占多数，实际 ${drawn}`);
  assert.ok(maxShift <= 5, `单店最大内移应克制（≤5m），实际 ${maxShift}m`);
});

test('A13-3-铺位收进楼板: 内收以中心为基准，只缩尺寸不改位置', () => {
  const lay = getLayout('f5');
  // 5F 伸出楼板外沿最多的一家（判读把外墙一排框宽了）
  const bad = lay.shops.find((s) => !polyInsideFootprint(s.poly, 'f5'));
  assert.ok(bad, '5F 应有伸出外沿的判读铺位作为样本');
  const fit = fitToSlab(bad.poly, 'f5');
  assert.ok(fit && fit.scale < 1, `${bad.name} 应被内收`);
  const cx0 = bad.poly.reduce((s, p) => s + p[0], 0) / bad.poly.length;
  const cx1 = fit.poly.reduce((s, p) => s + p[0], 0) / fit.poly.length;
  assert.ok(Math.abs(cx0 - cx1) < 1e-9, '内收以中心为基准，中心不应漂移');
  assert.ok(polygonArea(fit.poly) < polygonArea(bad.poly), '内收后面积应变小');
});

test('扶梯核: 每条斜升段末端在每一层都落在楼板上，且不落进中庭', () => {  for (const core of VERTICAL_CORES.filter((c) => c.type === 'escalator')) {
    assert.ok(core.dir, `${core.id} 应登记斜升方向`);
    const ex = core.x + core.dir[0] * ESCALATOR_RUN;
    const ez = core.z + core.dir[1] * ESCALATOR_RUN;
    for (const fid of core.floors) {
      assert.equal(isOnSlab(ex, ez, fid), true, `${core.id} 斜段末端 (${ex},${ez}) 在 ${fid} 应落在楼板上`);
    }
  }
});

test('A13-外壳: 体量轮廓包得住全部 8 层楼板（凸包性质），且 6–8F 之外的层也被包住', () => {
  for (const L of LEVELS) {
    for (const [x, z] of getLayout(L.id).outline) {
      // 轮廓顶点有的就是凸包顶点（在边界上），pointInPolygon 对边界点不稳定，用距离判
      const inside = MASSING.some((b) => pointInPolygon(x, z, b.footprint))
        || MASSING.some((b) => distToPolygonEdge(x, z, b.footprint) < 0.05);
      assert.ok(inside, `${L.id} 轮廓点 (${x},${z}) 应在外壳内或外壳边界上`);
    }
  }
  // 1–5F 是场景层：外壳从 1F 地面起算
  assert.equal(MASSING[0].baseLevel, 1);
});

test('几何工具: rectPolygon / translateTo / expandPolygon 行为可预期', () => {
  const r = rectPolygon(0, 0, 4, 2);
  assert.ok(Math.abs(polygonArea(r) - 8) < 1e-9);
  const t = translateTo(r, 10, 20);
  const cx = t.reduce((s, p) => s + p[0], 0) / t.length;
  const cz = t.reduce((s, p) => s + p[1], 0) / t.length;
  assert.ok(Math.abs(cx - 10) < 1e-9 && Math.abs(cz - 20) < 1e-9);
  const e = expandPolygon(r, 1);
  assert.ok(Math.abs(polygonArea(e)) > 8, '外扩后面积变大');
  assert.ok(pointInPolygon(0, 0, e));
});
