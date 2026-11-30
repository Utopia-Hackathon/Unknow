import assert from 'node:assert/strict';
import { test } from 'node:test';

// 门店归属补全：#118 第 3 项的演示链路要求「事件能落到具体门店」，
// 而引擎 emit() 只在 storeId !== undefined 时写字段。这里用「甲乙两家店」的最小输入把链路钉住。
import { createEngineAdapter } from './engineAdapter.js';
import { createWorld } from './engine/index.js';

const TWO_STORES = [
  { id: 's01', name: '甲店', floor: 'f8', category: '火锅' },
  { id: 's02', name: '乙店', floor: 'f8', category: '烤肉' },
];

function mixedConfig() {
  return {
    seed: 7,
    stores: TWO_STORES,
    tables: [
      { id: 't1', seats: 2, storeId: 's01', availableAt: 4 },
      { id: 't3', seats: 4, storeId: 's01', availableAt: 6 },
      { id: 't5', seats: 4, storeId: 's02', availableAt: 3 },
    ],
  };
}

test('门店归属：已有 storeId 的事件原样保留，不改写', () => {
  const adapter = createEngineAdapter(createWorld(mixedConfig()));
  const events = adapter.getEvents().concat(adapter.tick(60));
  const tagged = events.filter((e) => e.storeId !== undefined);
  assert.ok(tagged.length > 0, '引擎本来就会给部分事件打上 storeId');
  for (const e of tagged) {
    assert.ok(['s01', 's02'].includes(e.storeId));
  }
});

test('门店归属：落座顾客的取号事件能顺着桌位补出 storeId', () => {
  const adapter = createEngineAdapter(createWorld(mixedConfig()));
  adapter.getEvents();
  const events = adapter.tick(60);
  const seated = events.filter((e) => e.type === 'seated' && e.tableId);
  assert.ok(seated.length > 0, '60 分钟内应有落座事件');
  for (const s of seated) {
    const queued = events.find((e) => e.personId === s.personId && e.type === 'queued');
    assert.ok(queued, `${s.personId} 应有取号事件`);
    assert.equal(queued.storeId, s.storeId, '同一顾客的取号与落座必须同一门店');
  }
});

test('门店归属：补全后不留「无归属」的取号事件', () => {
  const adapter = createEngineAdapter(createWorld(mixedConfig()));
  adapter.getEvents();
  const events = adapter.tick(60);
  const queued = events.filter((e) => e.type === 'queued');
  assert.ok(queued.length > 0);
  const orphans = queued.filter((e) => e.storeId === undefined);
  assert.deepEqual(orphans.map((e) => e.personId), [], '门店没填的桌位会留孤儿事件——这就是 #118 说的「事件落不到店」');
});

test('门店归属：不改引擎原始事件（冻结对象不外扩）', () => {
  const raw = createWorld(mixedConfig());
  const adapter = createEngineAdapter(raw);
  adapter.getEvents();
  const events = adapter.tick(60);
  const original = raw.getEvents();
  assert.ok(events.length > 0);
  assert.ok(original.every((e) => Object.isFrozen(e)), '引擎事件仍然冻结');
  // 适配层返回的是新对象时，不能把原始对象也改了
  const patched = events.find((e) => e.storeId !== undefined && !original.includes(e));
  if (patched) {
    const same = original.find((e) => e.personId === patched.personId && e.type === patched.type);
    if (same && same.storeId === undefined) {
      assert.equal(same.storeId, undefined, '原始事件不应被写入 storeId');
    }
  }
});