import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUnitNo,
  nameCompatible,
  centroidOf,
  collectCandidates,
  fitSimilarity,
  pairwiseRatios,
  registerFloor,
} from './register-plans.mjs';

test('normalizeUnitNo：待补/空白/大小写统一', () => {
  assert.equal(normalizeUnitNo(' l809a '), 'L809A');
  assert.equal(normalizeUnitNo('待补'), '');
  assert.equal(normalizeUnitNo('N/A'), '');
  assert.equal(normalizeUnitNo(null), '');
});

test('nameCompatible：只认包含关系，单字不认', () => {
  assert.equal(nameCompatible('曼玉融合餐厅', '曼玉'), true);
  assert.equal(nameCompatible('胖哥俩肉蟹煲', '胖哥俩'), true);
  assert.equal(nameCompatible('太二酸菜鱼', '巴奴毛肚火锅'), false);
  assert.equal(nameCompatible('王', '王繁星面馆'), false);
});

test('centroidOf：优先用 plan 的 centroid，缺失时按多边形算', () => {
  assert.deepEqual(centroidOf({ centroid: [1.5, -2.5] }), [1.5, -2.5]);
  assert.deepEqual(centroidOf({ outer: [[0, 0], [2, 0], [2, 2], [0, 2]] }), [1, 1]);
});

test('fitSimilarity：可还原已知相似变换', () => {
  const c = [2 * Math.cos(Math.PI / 6), 2 * Math.sin(Math.PI / 6)];
  const map = ([x, y]) => [c[0] * x - c[1] * y + 5, c[0] * y + c[1] * x - 3];
  const source = [[0, 0], [4, 0], [0, 3]];
  const pairs = source.map((p, i) => ({
    storeId: `s${i + 1}`,
    blockId: `b${i + 1}`,
    storePoint: p,
    blockPoint: map(p),
  }));
  const fit = fitSimilarity(pairs);
  assert.equal(fit.ok, true);
  assert.ok(Math.abs(fit.scale - 2) < 1e-5);
  assert.ok(Math.abs(fit.rotationDeg - 30) < 1e-3);
  assert.deepEqual(fit.translate, [5, -3]);
  assert.ok(fit.rms < 1e-6);
});

test('collectCandidates：unitNo 唯一才算硬锚点，重复铺位号只作候选', () => {
  const plan = {
    blocks: [
      { id: 'b1', centroid: [10, 20] },
      { id: 'b2', centroid: [30, 40] },
      { id: 'b3', centroid: [50, 60] },
    ],
  };
  const names = {
    blocks: {
      b1: { name: '太二酸菜鱼', unitNo: 'L809A' },
      b2: { name: '果雨吧', unitNo: 'L809B' },
      b3: { name: '果雨吧', unitNo: 'L809B' },
    },
  };
  const stores = [
    { id: 's1', floor: 'f8', name: '太二酸菜鱼', unitNo: 'L809A', x: 1, z: 2 },
    { id: 's2', floor: 'f8', name: '果雨吧', unitNo: '待补', x: 3, z: 4, source: '导览屏 L809B' },
    { id: 's3', floor: 'f8', name: '曼玉', unitNo: 'L814', x: 5, z: 6 },
  ];
  const got = collectCandidates({ plan, names, stores });
  assert.deepEqual(got.ambiguousUnitNos, [{ unitNo: 'L809B', blockIds: ['b2', 'b3'] }]);
  assert.equal(got.pairs.filter((p) => p.confidence === 'confident').length, 1);
  assert.equal(got.pairs.filter((p) => p.confidence === 'candidate').length, 2);
  assert.ok(got.pairs.every((p) => p.storeId !== 's3'));
});

function consistentFloor() {
  const plan = {
    blocks: [
      { id: 'b1', centroid: [10, 20] },
      { id: 'b2', centroid: [14, 20] },
      { id: 'b3', centroid: [10, 23] },
      { id: 'b4', centroid: [-50, -50] },
    ],
  };
  const names = {
    blocks: {
      b1: { name: '甲店', unitNo: 'L1' },
      b2: { name: '乙店', unitNo: 'L2' },
      b3: { name: '丙店', unitNo: 'L3' },
      b4: { name: '丁店' },
    },
  };
  const stores = [
    { id: 's1', floor: 'f8', name: '甲店', unitNo: 'L1', x: 0, z: 0 },
    { id: 's2', floor: 'f8', name: '乙店', unitNo: 'L2', x: 4, z: 0 },
    { id: 's3', floor: 'f8', name: '丙店', unitNo: 'L3', x: 0, z: 3 },
    { id: 's4', floor: 'f8', name: '丁店', unitNo: '待补', x: 100, z: 100 },
  ];
  return { plan, names, stores };
}

test('registerFloor：三个一致硬锚点才产出可导览清单', () => {
  const { plan, names, stores } = consistentFloor();
  const got = registerFloor({ floor: 'f8', plan, names, stores });
  assert.equal(got.status, 'ok');
  assert.equal(got.navigable.length, 3);
  assert.deepEqual(got.navigable.map((n) => n.storeId), ['s1', 's2', 's3']);
  assert.equal(got.transform.scale, 1);
  assert.deepEqual(got.transform.translate, [10, 20]);
  assert.equal(got.confidentRatios.spread, 0);
});

test('registerFloor：硬锚点不足时不拟合、不产出导览映射', () => {
  const { plan, names, stores } = consistentFloor();
  const got = registerFloor({ floor: 'f8', plan, names, stores: stores.slice(0, 2) });
  assert.equal(got.status, 'insufficient_anchors');
  assert.equal(got.transform, null);
  assert.deepEqual(got.navigable, []);
  assert.match(got.blocker, /2\/3/);
});

test('registerFloor：间距比不自洽时判失败，诊断拟合永远 unusable', () => {
  const { plan, names, stores } = consistentFloor();
  plan.blocks[2].centroid = [50, 80]; // 把 b3 挪远，破坏相似变换
  const ratios = pairwiseRatios([
    { storePoint: [0, 0], blockPoint: [10, 20] },
    { storePoint: [4, 0], blockPoint: [14, 20] },
    { storePoint: [0, 3], blockPoint: [50, 80] },
  ]);
  assert.ok(ratios.spread > 0.15);
  const got = registerFloor({ floor: 'f8', plan, names, stores });
  assert.equal(got.status, 'inconsistent_geometry');
  assert.deepEqual(got.navigable, []);
  assert.equal(got.diagnostic.usable, false);
});

test('registerFloor：names.json 缺失时明确报 no_names', () => {
  const { plan, stores } = consistentFloor();
  const got = registerFloor({ floor: 'f8', plan, names: null, stores });
  assert.equal(got.status, 'no_names');
  assert.deepEqual(got.navigable, []);
});
