import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createEngineAdapter } from './engineAdapter.js';
import { demoConfig, demoStores, DEMO_TABLES } from './demoScenario.js';
import { createWorld } from './engine/index.js';

const STORES = [
  { id: 's01', name: '巴奴毛肚火锅', floor: 'f8', category: '火锅' },
  { id: 's10', name: 'CGV 影城', floor: 'f6', category: '影院' },
];

test('demoStores 排除影院，不补假点位', () => {
  const picked = demoStores(STORES);
  assert.deepEqual(picked.map((s) => s.id), ['s01']);
  assert.deepEqual(demoStores(undefined), []);
  assert.deepEqual(demoStores([{ name: '缺 id 与楼层' }]), []);
});

test('demoConfig 只给输入，不含任何指标结果字段', () => {
  const cfg = demoConfig(STORES);
  const text = JSON.stringify(cfg);
  for (const key of ['lossRate', 'sampleSize', 'seated', 'lost', 'censored']) {
    assert.ok(!text.includes(key), `demoConfig 不应出现结果字段 ${key}`);
  }
  assert.equal(cfg.seed, 20261130);
  assert.deepEqual(cfg.tables.map((t) => t.id), DEMO_TABLES.map((t) => t.id));
});

test('适配层：首次取数补上引擎 t=0 已产生的事件，之后与引擎同步', () => {
  const raw = createWorld(demoConfig(STORES));
  const world = createEngineAdapter(raw);
  const atStart = world.getEvents();
  assert.ok(atStart.length > 0, '引擎构造时会立刻产生 t=0 事件，适配层不能漏');
  assert.deepEqual(atStart, raw.getEvents());

  const afterTick = world.tick(120);
  const all = world.getEvents();
  assert.ok(afterTick.length > 0, '推进 120 分钟必须产生事件');
  // 引擎带 getEvents() 时适配层直接透传，不做二次累计——两边必须逐条相等
  assert.deepEqual(all, raw.getEvents());
  // 引擎的「已交付」游标从 0 起算，故 tick() 增量含 t=0 那几条、再到新增事件；
  // 这里只断言「全量尾部 = 增量尾部」，不假设与 atStart 不重叠。
  assert.deepEqual(afterTick, all.slice(-afterTick.length), '增量 = 全量尾部');
  // 两条约束都要成立：① 增量是构造后引擎事件的前缀；② 全量不能被适配层二次累计。
  assert.deepEqual(afterTick, raw.getEvents().slice(0, afterTick.length), '增量 = 引擎事件序列前缀');
  assert.equal(all.length, raw.getEvents().length, '全量就是引擎事件数，没有翻倍');

  const again = world.getEvents();
  assert.equal(again.length, all.length, '重复取全量不应追加事件');
});

test('适配层：没有 getEvents() 时用 tick 增量兜底累计', () => {
  const raw = createWorld(demoConfig(STORES));
  const initial = raw.getEvents();
  const noAll = {
    get tables() { return raw.tables; },
    releaseTable: (id) => raw.releaseTable(id),
    tick: (m) => raw.tick(m),
    getMetrics: (w) => raw.getMetrics(w),
    applyScenario: (o) => raw.applyScenario(o),
  };
  const world = createEngineAdapter(noAll);
  assert.deepEqual(world.getEvents(), [], '没有全量接口时缓存从空开始，不伪造');
  const batch = world.tick(120);
  assert.deepEqual(world.getEvents(), batch);
  assert.equal(world.getEvents().length, batch.length);
  assert.ok(batch.length > 0 && initial.length > 0);
});

test('适配层：tick(minutes) 只返回本次增量，不重复交付', () => {
  const world = createEngineAdapter(createWorld(demoConfig(STORES)));
  world.getEvents();
  const continuous = [];
  let batch = world.tick(30);
  continuous.push(...batch);
  const first = batch.length;
  batch = world.tick(30);
  continuous.push(...batch);
  // 两段增量首尾相接 = 一次 tick(60) 的结果，说明没有重复也没有漏
  const single = createEngineAdapter(createWorld(demoConfig(STORES)));
  const oneShot = single.tick(60);
  assert.equal(continuous.length, oneShot.length, '分段推进与一次推进事件数一致');
  assert.deepEqual(continuous.map((e) => `${e.t}:${e.type}:${e.personId}`),
    oneShot.map((e) => `${e.t}:${e.type}:${e.personId}`));
  assert.ok(first > 0);
});

test('适配层：指标补 windowMinutes / simulated，window 原对象保留', () => {
  const world = createEngineAdapter(createWorld(demoConfig(STORES)));
  world.tick(120);
  const m = world.getMetrics();
  assert.equal(typeof m.window, 'object');
  assert.equal(m.windowMinutes, m.window.minutes);
  assert.equal(m.simulated, true);
  assert.equal(m.sampleSize, m.detail.seated + m.detail.lost, '分母 = 入座 + 流失');
});

test('适配层：tables 是每次新取的快照，释放后 occupied 跟着变', () => {
  const world = createEngineAdapter(createWorld(demoConfig(STORES)));
  world.tick(120);
  const first = world.tables.find((t) => t.id === 't1');
  assert.equal(first.occupied, true);
  assert.equal(world.releaseTable('t1'), true);
  const second = world.tables.find((t) => t.id === 't1');
  assert.notEqual(first, second, '不可缓存同一对象');
});

test('适配层：applyScenario 前后两侧口径一致且来自引擎重放', () => {
  const world = createEngineAdapter(createWorld(demoConfig(STORES)));
  world.tick(120);
  const result = world.applyScenario({ addTables: 4, dropArrivalRate: 0, extendPatience: 10 });
  assert.equal(result.before.windowMinutes, 120);
  assert.equal(result.after.windowMinutes, 120);
  assert.equal(result.before.simulated, true);
  assert.equal(result.after.simulated, true);
  assert.equal(typeof result.delta.lossRate, 'number');
});

test('适配层：缺方法的世界直接拒绝，不静默降级', () => {
  assert.throws(() => createEngineAdapter({}), TypeError);
  assert.throws(() => createEngineAdapter(null), TypeError);
});