// 点选守卫的纯函数断言（#133）。
// 覆盖四种组合：同店/异店 × 动画在跑/已结束，以及没有进行中的目标（null）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRepeatPick } from './rideGuard.js';

test('同店 + 动画在跑 → 忽略（#133 的根因场景）', () => {
  assert.equal(isRepeatPick({ targetId: 's01', rideTargetId: 's01', animating: true }), true);
});

test('同店但动画已结束 → 允许再次飞近', () => {
  assert.equal(isRepeatPick({ targetId: 's01', rideTargetId: 's01', animating: false }), false);
});

test('换一家店 → 允许改道（不能被当成重复点选）', () => {
  assert.equal(isRepeatPick({ targetId: 's02', rideTargetId: 's01', animating: true }), false);
});

test('没有进行中的目标 → 放行', () => {
  assert.equal(isRepeatPick({ targetId: 's01', rideTargetId: null, animating: true }), false);
  assert.equal(isRepeatPick({ targetId: '', rideTargetId: '', animating: true }), false);
});
