import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlanFloors, isWalkable } from './planScene.js';
import { canWalkSegment, findWalkRoute } from './planWalking.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const rectangle = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

test('3F real atrium path keeps additional clearance through the reported bottleneck', () => {
  const floor = 'f3';
  const plan = read('../data/plans/f3/plan.json');
  const align = read('../data/plans/CALIBRATION.json').floors;
  const model = buildPlanFloors([{ floor, plan }], { align });
  const from = { x: 14.914404411764714, z: 11.37168268382355 };
  const to = { x: 14.62974225754612, z: 18.64820753101485 };
  assert.equal(canWalkSegment(model, floor, from, to, 0.55), false);
  const route = findWalkRoute(model, floor, from, to);
  assert.ok(route.length > 2);
  assert.ok(route.slice(1).every((point, index) => canWalkSegment(model, floor, route[index], point, 0.55)));
});

test('a narrow corridor falls back to the actual collision radius', () => {
  const floor = { id: 'f1', hull: rectangle(0, 0, 12, 12),
    holesPoly: [rectangle(2.5, 0, 9.5, 5.55), rectangle(2.5, 6.45, 9.5, 12)], units: [] };
  const model = { floors: [floor] };
  const from = { x: 1, z: 6 };
  const to = { x: 11, z: 6 };
  assert.equal(canWalkSegment(model, 'f1', from, to, 0.55), false);
  const route = findWalkRoute(model, 'f1', from, to);
  assert.ok(route.length >= 2);
  assert.ok(route.slice(1).every((point, index) => canWalkSegment(model, 'f1', route[index], point)));
  assert.ok(route.some((point) => !isWalkable(model, 'f1', point.x, point.z, 0.55)) ||
    route.slice(1).some((point, index) => !canWalkSegment(model, 'f1', route[index], point, 0.55)));
});

test('an endpoint near the wall can join a padded route', () => {
  const model = { floors: [{ id: 'f1', hull: rectangle(0, 0, 12, 12), holesPoly: [], units: [] }] };
  const from = { x: 0.85, z: 4 };
  const to = { x: 10, z: 4 };
  assert.equal(isWalkable(model, 'f1', from.x, from.z, 0.35), true);
  assert.equal(isWalkable(model, 'f1', from.x, from.z, 0.55), false);
  const route = findWalkRoute(model, 'f1', from, to);
  assert.ok(route.length >= 2);
  assert.deepEqual(route[0], { ...from, floor: 'f1' });
  assert.deepEqual(route.at(-1), { ...to, floor: 'f1' });
  assert.ok(route.slice(1).every((point, index) => canWalkSegment(model, 'f1', route[index], point)));
});
