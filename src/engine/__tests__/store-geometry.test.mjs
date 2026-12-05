// 点位几何门禁的单测（Issue #86 / A-08）。
// 覆盖：真实数据全过（门口两条已知缺陷只告警）、中庭、楼板外、楼层引用、门口方向/距离。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getLayout } from '../../floorPlan.js';
import { checkStoreGeometry, KNOWN_ENTRANCE_DEFECTS } from './store-geometry-check.mjs';

const rawStoreData = JSON.parse(readFileSync(new URL('../../../data/stores.json', import.meta.url), 'utf8'));
// #170：stores.json 里新增了「只供搜索、无坐标」的名录条目（x/z=null）。
// 几何门禁判的是**契约点位**，只取有坐标的那批，别把名录条目算进 PASS/FAIL。
const storeData = {
  ...rawStoreData,
  stores: rawStoreData.stores.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.z)),
};
const byId = (id) => storeData.stores.find((s) => s.id === id);
const pick = (results, code) => results.find((r) => r.code === code);

test('正式点位：楼板与楼层判据 PASS，门口只有已登记缺陷（WARN）', () => {
  const results = checkStoreGeometry(storeData);
  assert.equal(pick(results, 'STORE_ON_SLAB').level, 'PASS');
  assert.equal(pick(results, 'STORE_FLOOR').level, 'PASS');
  const entrance = pick(results, 'STORE_ENTRANCE');
  assert.equal(entrance.level, 'WARN');
  for (const id of Object.keys(KNOWN_ENTRANCE_DEFECTS)) {
    assert.match(entrance.msg, new RegExp(id), `已知缺陷 ${id} 应出现在告警里`);
  }
});

test('点位落在中庭或楼板外 → STORE_ON_SLAB FAIL', () => {
  const s = byId('s01');
  const atrium = getLayout(s.floor).atrium;
  for (const [x, z] of [[atrium.cx, atrium.cz], [1000, 1000]]) {
    const results = checkStoreGeometry({ ...storeData, stores: [{ ...s, x, z }] });
    assert.equal(pick(results, 'STORE_ON_SLAB').level, 'FAIL');
  }
});

test('点位引用未声明的楼层 → STORE_FLOOR FAIL', () => {
  const s = byId('s01');
  const floors = storeData.floors.filter((f) => f.id !== s.floor);
  const results = checkStoreGeometry({ ...storeData, floors, stores: [s] });
  assert.equal(pick(results, 'STORE_FLOOR').level, 'FAIL');
});

test('门口缺失/反向/超距 → STORE_ENTRANCE FAIL（白名单不外溢）', () => {
  // s01 不在已知缺陷名单里：任何门口违规都必须判失败
  const s = byId('s01');
  const e = s.entrance;
  const mirrored = { x: 2 * s.x - e.x, z: 2 * s.z - e.z };
  const far = { x: s.x + 8 * (e.x - s.x), z: s.z + 8 * (e.z - s.z) };
  for (const entrance of [null, mirrored, far]) {
    const results = checkStoreGeometry({ ...storeData, stores: [{ ...s, entrance }] });
    assert.equal(pick(results, 'STORE_ENTRANCE').level, 'FAIL', `entrance=${JSON.stringify(entrance)} 应判失败`);
  }
});

test('白名单不外溢：未登记的店出现同样的「门口在门脸背面」→ FAIL', () => {
  // 真实数据里 s02 同款违规是 WARN（见上一条用例的 msg）；这里换成未登记的 s03，
  // 用同样的「关于门店中心镜像」构造，必须判失败。
  const s03 = byId('s03');
  const mirrored = { x: 2 * s03.x - s03.entrance.x, z: 2 * s03.z - s03.entrance.z };
  const results = checkStoreGeometry({ ...storeData, stores: [{ ...s03, entrance: mirrored }] });
  assert.equal(pick(results, 'STORE_ENTRANCE').level, 'FAIL');
  assert.match(pick(results, 'STORE_ENTRANCE').msg, /s03/);
});

test('缺少点位表或楼层表 → STORE_GEOMETRY_SOURCE FAIL（不静默放行）', () => {
  for (const data of [{}, { stores: [] }, { stores: storeData.stores, floors: [] }]) {
    const results = checkStoreGeometry(data);
    assert.equal(results.length, 1);
    assert.equal(results[0].code, 'STORE_GEOMETRY_SOURCE');
    assert.equal(results[0].level, 'FAIL');
  }
});
