import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlanFloors, isWalkable } from './planScene.js';
import { addPlanEntrance } from './planEntrance.js';
import { canWalkSegment, findWalkRoute } from './planWalking.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('模型示意入口有门洞和连续可走区域，墙外其他位置不可走', () => {
  const plans = Array.from({ length: 8 }, (_, index) => {
    const floor = `f${index + 1}`;
    return { floor, plan: read(`../data/plans/${floor}/plan.json`),
      names: read(`../data/plans/${floor}/names.json`).blocks };
  });
  const model = buildPlanFloors(plans, { align: read('../data/plans/CALIBRATION.json').floors });
  const fits = read('../data/plans/NAVIGATION.json').entranceFits;
  const result = addPlanEntrance(model, fits);
  assert.equal(result.status, 'model-fit');
  assert.ok(result.evidence);
  assert.equal(isWalkable(model, 'f1', result.outside.x, result.outside.z), true);
  assert.equal(isWalkable(model, 'f1', -32, 14), false);
  assert.equal(canWalkSegment(model, 'f1', result.outside, result.inside), true);
  const route = findWalkRoute(model, 'f1', result.outside, result.inside);
  assert.ok(route.length >= 2);
  assert.ok(route.slice(1).every((point, index) => canWalkSegment(model, 'f1', route[index], point)));
  assert.equal(model.shell.children.filter(({ userData }) => userData.kind === 'plan-demo-entrance').length, 1);
  assert.equal(addPlanEntrance(model, fits), result);
});
