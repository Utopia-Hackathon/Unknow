import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeStoresPayload } from './mockData.js';

const FLOORS = [
  { id: 'f1', level: 1 },
  { id: 'f8', level: 8 },
];

const NAVIGABLE = {
  id: 's02',
  name: '太二酸菜鱼',
  floor: 'f8',
  x: 1,
  z: 2,
  entrance: { x: 1.5, z: 2.5 },
};

const CATALOG_ONLY = {
  id: 'c1-01',
  name: '瑞幸咖啡',
  floor: 'f1',
  x: null,
  z: null,
  entrance: null,
  coordNote: '坐标待核——仅支持搜索，不支持导航',
};

test('stores payload 同时接受可导航点位与仅搜索名录', () => {
  const r = normalizeStoresPayload({ floors: FLOORS, stores: [NAVIGABLE, CATALOG_ONLY] });
  assert.ok(r);
  assert.equal(r.stores.length, 2);
  assert.equal(r.floors.find((floor) => floor.id === 'f1').y, -20);
});

test('有 x/z 但缺 entrance 的点位仍拒收', () => {
  const r = normalizeStoresPayload({
    floors: FLOORS,
    stores: [{ ...NAVIGABLE, entrance: null }],
  });
  assert.equal(r, null);
});

test('无坐标名录必须有无坐标说明和 null entrance', () => {
  assert.equal(normalizeStoresPayload({
    floors: FLOORS,
    stores: [{ ...CATALOG_ONLY, coordNote: '' }],
  }), null);
  assert.equal(normalizeStoresPayload({
    floors: FLOORS,
    stores: [{ ...CATALOG_ONLY, entrance: { x: 1, z: 2 } }],
  }), null);
});
