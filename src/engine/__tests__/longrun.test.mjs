import test from 'node:test';
import { createWorld } from '../index.js';
import { checkLongRun } from './longrun-check.mjs';

test('3000 tick 指标守恒、确定，事件历史有界', (t) => {
  t.diagnostic(checkLongRun(createWorld));
});
