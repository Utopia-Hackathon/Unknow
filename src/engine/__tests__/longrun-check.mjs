import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const TICKS = 3000;
// 默认演示只生成 120 分钟内的有限批取号。测试同时限制历史大小，
// 并确认客流结束后，重复放桌和 tick 不会继续追加事件。
const MAX_DEMO_EVENTS = 1024;

function checkNumbers(record) {
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'number') {
      assert.ok(Number.isFinite(value) && value >= 0, `${key} 数值非法：${value}`);
    } else if (value && typeof value === 'object') {
      checkNumbers(value);
    }
  }
}

function run(factory) {
  const world = factory({ seed: 20261127 });
  let lastSample = 0;
  let lastTime = -Infinity;
  let eventCount = 0;
  let settledCount;
  let snapshot;
  for (let i = 1; i <= TICKS; i++) {
    if (i % 25 === 0) world.releaseTable('t1');
    for (const event of world.tick(0.25)) {
      assert.ok(Number.isFinite(event.t) && event.t >= lastTime, '事件时间倒退或非法');
      lastTime = event.t;
      eventCount += 1;
    }
    assert.ok(eventCount <= MAX_DEMO_EVENTS, '默认演示事件数超出上限');

    snapshot = world.getMetrics();
    const { sampleSize, detail, lossRate } = snapshot;
    checkNumbers(snapshot);
    assert.equal(sampleSize, detail.seated + detail.lost);
    assert.ok(lossRate === null || (Number.isFinite(lossRate) && lossRate >= 0 && lossRate <= 1));
    assert.ok(sampleSize >= lastSample, '样本量倒退');
    lastSample = sampleSize;

    if (i === TICKS / 2) settledCount = eventCount;
  }
  assert.ok(snapshot.sampleSize >= 30 && eventCount > 0, '长跑未覆盖真实模拟事件');
  assert.equal(eventCount, settledCount, '客流结束后事件历史仍在增长');
  const history = world.getEvents();
  assert.equal(history.length, eventCount, '累计增量与事件历史数不一致');
  return { snapshot, history };
}

export function checkLongRun(factory) {
  const start = performance.now();
  const first = run(factory);
  assert.deepEqual(run(factory), first, '相同 seed 的长跑结果不一致');
  return `同种子 2 × ${TICKS} tick，事件 ${first.history.length}/${MAX_DEMO_EVENTS} 条，耗时 ${(performance.now() - start).toFixed(1)}ms`;
}
