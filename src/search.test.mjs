// 搜索三态单测（#170 放宽校验后新增）：
// 有坐标 → found（可高亮/可走路）；无坐标名录条目 → noCoords（明确提示，不假装能跳）；
// 完全未收录 → notFound。catalogNoCoords 的旧行为保持不变。
import assert from 'node:assert/strict';
import test from 'node:test';
import { searchStores } from './search.js';

const FLOORS = [{ id: 'f1', name: '1F' }, { id: 'f8', name: '8F' }];

const WITH_COORDS = { id: 's02', name: '太二酸菜鱼', floor: 'f8', category: '酸菜鱼', x: 6, z: -9 };

const CATALOG_ONLY = {
  id: 'c1-01', name: 'NIKE', floor: 'f1', category: '运动',
  x: null, z: null, entrance: null,
  coordNote: '坐标待核——仅支持搜索，不支持导航',
};

test('有坐标的命中 → found', () => {
  const r = searchStores('太二', [WITH_COORDS], [], FLOORS);
  assert.equal(r.status, 'found');
  assert.equal(r.matches[0].id, 's02');
});

test('只有无坐标条目命中 → noCoords，并带出 coordNote', () => {
  const r = searchStores('nike', [CATALOG_ONLY], [], FLOORS);
  assert.equal(r.status, 'noCoords');
  assert.match(r.message, /坐标待核/);
  assert.match(r.message, /数据待补/);
});

test('有坐标优先于无坐标：同名混合时只返回可导航的', () => {
  const r = searchStores('nike', [CATALOG_ONLY, { ...CATALOG_ONLY, id: 's99', x: 1, z: 2 }], [], FLOORS);
  assert.equal(r.status, 'found');
  assert.equal(r.matches.length, 1);
  assert.equal(r.matches[0].id, 's99');
});

test('平面命名块有显式 navigable 标记 → found（不伪造 x/z）', () => {
  const planBlock = { id: 'f8:b002', blockId: 'b002', name: '麻布食堂', floor: 'f8', navigable: true };
  const r = searchStores('麻布', [planBlock], [], FLOORS);
  assert.equal(r.status, 'found');
  assert.equal(r.matches[0].blockId, 'b002');
});

test('catalogNoCoords 旧行为不变', () => {
  const r = searchStores('凑凑', [], [{ name: '凑凑火锅', note: '已关闭' }], FLOORS);
  assert.equal(r.status, 'noCoords');
  assert.match(r.message, /已关闭/);
});

test('空查询 / 未收录', () => {
  assert.equal(searchStores('  ', [WITH_COORDS], [], FLOORS).status, 'empty');
  assert.equal(searchStores('不存在的店', [WITH_COORDS], [], FLOORS).status, 'notFound');
});
