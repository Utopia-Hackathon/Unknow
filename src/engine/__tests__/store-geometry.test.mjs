import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ATRIUM } from '../../floorPlan.js';
import { checkStoreGeometry } from './store-geometry-check.mjs';

const storeData = JSON.parse(readFileSync(new URL('../../../data/stores.json', import.meta.url), 'utf8'));
const firstStore = storeData.stores[0];

function resultFor(store, code) {
  return checkStoreGeometry({ ...storeData, stores: [store] }).find((result) => result.code === code);
}

test('正式点位通过楼板、楼层和门口几何检查', () => {
  assert.deepEqual(checkStoreGeometry(storeData).map(({ level }) => level), ['PASS', 'PASS', 'PASS']);
});

test('中庭和楼板外的点位会失败', () => {
  for (const [x, z] of [[ATRIUM.cx, ATRIUM.cz], [1000, 1000]]) {
    assert.equal(resultFor({ ...firstStore, x, z }, 'STORE_ON_SLAB').level, 'FAIL');
  }
});

test('引用未声明的楼层会失败', () => {
  const floors = storeData.floors.filter(({ id }) => id !== firstStore.floor);
  const results = checkStoreGeometry({ floors, stores: [firstStore] });
  assert.equal(results.find(({ code }) => code === 'STORE_FLOOR').level, 'FAIL');
});

test('门口缺失、落在中庭、朝向店后或距门脸太远时会失败', () => {
  const { x, z, entrance } = firstStore;
  for (const badEntrance of [
    null,
    { x: ATRIUM.cx, z: ATRIUM.cz },
    { x: 2 * x - entrance.x, z: 2 * z - entrance.z },
    { x: x + 6 * (entrance.x - x), z: z + 6 * (entrance.z - z) },
  ]) {
    assert.equal(resultFor({ ...firstStore, entrance: badEntrance }, 'STORE_ENTRANCE').level, 'FAIL');
  }
});
